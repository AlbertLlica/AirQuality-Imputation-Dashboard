"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import * as echarts from "echarts"
import { Button } from "@/components/ui/button"
import { highlightSync, type HighlightState } from "@/lib/highlight-sync"
import {
  computeImputationFor,
  imputeWithPristi,
  imputeWithSdagrin,
  imputeWithCofill,
  type ImputationMethod,
} from "@/lib/imputation-methods"

type Aggregation = "hour" | "day" | "week"

interface AirQualityData {
  time: Date
  station_id?: string | number
  city_id?: string | number
  district_id?: string | number
  PM25_Concentration?: number
  PM10_Concentration?: number
  NO2_Concentration?: number
  CO_Concentration?: number
  O3_Concentration?: number
  SO2_Concentration?: number
  [key: string]: any
}

interface Props {
  data: AirQualityData[]
  metrics: string[]
  timeScale: "hours" | "days" | "weeks"
  selectedTimeRange: { start: Date; end: Date } | null
  advancedFilters: any
  selectedStationName?: string | null
}

const METRIC_LABELS: Record<string, string> = {
  PM25_Concentration: "PM2.5",
  PM10_Concentration: "PM10",
  NO2_Concentration: "NO2",
  CO_Concentration: "CO",
  O3_Concentration: "O3",
  SO2_Concentration: "SO2",
}

const METRIC_COLORS: Record<string, string> = {
  PM25_Concentration: "#dc2626",
  PM10_Concentration: "#ea580c",
  NO2_Concentration: "#ca8a04",
  CO_Concentration: "#16a34a",
  O3_Concentration: "#2563eb",
  SO2_Concentration: "#7c3aed",
}

export default function EChartsTimeSeries({
  data,
  metrics,
  timeScale,
  selectedTimeRange,
  advancedFilters,
  selectedStationName,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<echarts.ECharts | null>(null)
  const ignorePointerRef = useRef(false)
  const lastHoverIdxRef = useRef<number | null>(null)
  const pointerRafRef = useRef<number | null>(null)
  const dataZoomStateRef = useRef<{ start: number; end: number }>({ start: 50, end: 100 })
  const [aggregation, setAggregation] = useState<Aggregation>(
    timeScale === "hours" ? "hour" : timeScale === "days" ? "day" : "week",
  )
  const [showMissing, setShowMissing] = useState(false)
  const [imputationMethods, setImputationMethods] = useState<Set<ImputationMethod>>(new Set())
  const [showImpMenu, setShowImpMenu] = useState(false)
  const [downloadMethod, setDownloadMethod] = useState<ImputationMethod | null>(null)
  const [highlight, setHighlight] = useState<HighlightState>({ enabled: false, granularity: "day", range: null })
  const [downloading, setDownloading] = useState(false)
  const [showImputationPanel, setShowImputationPanel] = useState(false)
  const [visibleMetrics, setVisibleMetrics] = useState<Set<string>>(new Set(metrics))
  const [pristiImputed, setpristiImputed] = useState<Record<string, (number | null)[]>>({})
  const [sdagrinImputed, setSdagrinImputed] = useState<Record<string, (number | null)[]>>({})
  const [cofillImputed, setCofillImputed] = useState<Record<string, (number | null)[]>>({})

  const { categories, seriesMap, coverageMeta, bucketStarts } = useMemo(() => {
    const groupKey = (d: Date) => {
      const dt = new Date(d)
      if (aggregation === "hour") {
        return `${dt.getUTCFullYear()}-${dt.getUTCMonth()}-${dt.getUTCDate()}-${dt.getUTCHours()}`
      }
      if (aggregation === "day") {
        return `${dt.getUTCFullYear()}-${dt.getUTCMonth()}-${dt.getUTCDate()}`
      }
      const firstOfWeek = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate()))
      const day = firstOfWeek.getUTCDay()
      const diff = (day === 0 ? -6 : 1) - day
      firstOfWeek.setUTCDate(firstOfWeek.getUTCDate() + diff)
      return `${firstOfWeek.getUTCFullYear()}-${firstOfWeek.getUTCMonth()}-${firstOfWeek.getUTCDate()}`
    }

    const buckets = new Map<string, AirQualityData[]>()
    for (const item of data) {
      if (!item?.time) continue
      const key = groupKey(item.time)
      if (!buckets.has(key)) buckets.set(key, [])
      buckets.get(key)!.push(item)
    }

    const sortedKeys = Array.from(buckets.keys()).sort((a, b) => {
      const pa = a.split("-").map(Number)
      const pb = b.split("-").map(Number)
      if (pa[0] !== pb[0]) return pa[0] - pb[0]
      if (pa[1] !== pb[1]) return pa[1] - pb[1]
      if (pa[2] !== pb[2]) return pa[2] - pb[2]
      return (pa[3] || 0) - (pb[3] || 0)
    })

    const categories: string[] = []
    const bucketStarts: Date[] = []
    sortedKeys.forEach((k) => {
      const [y, m, d, h] = k.split("-").map(Number)
      if (aggregation === "hour") {
        categories.push(`${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")} ${String(h).padStart(2, "0")}:00`)
        bucketStarts.push(new Date(Date.UTC(y, m, d, h, 0, 0)))
      } else if (aggregation === "day") {
        categories.push(`${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`)
        bucketStarts.push(new Date(Date.UTC(y, m, d, 0, 0, 0)))
      } else {
        categories.push(`${y}-W${String(d).padStart(2, "0")}/${String(m + 1).padStart(2, "0")}`)
        bucketStarts.push(new Date(Date.UTC(y, m, d, 0, 0, 0)))
      }
    })

    const seriesMap: Record<string, (number | null)[]> = {}
    // coverage metadata to enrich tooltips
    const coverageMeta: Record<string, any> = {}
    for (const metric of metrics) {
      seriesMap[metric] = sortedKeys.map((k) => {
        const arr = buckets.get(k) || []
        const vals = arr
          .map((x) => x[metric] as number)
          .filter((v) => typeof v === "number" && !Number.isNaN(v))
        if (!vals.length) return null
        const sum = vals.reduce((s, v) => s + v, 0)
        return sum / vals.length
      })
    }

    // Build coverage meta aligned with categories (per bucket and per metric)
    sortedKeys.forEach((k, idx) => {
      const arr = buckets.get(k) || []
      if (aggregation === "day") {
        const hoursGlobal = new Set<number>()
        const hoursByMetric: Record<string, Set<number>> = {}
        for (const metric of metrics) hoursByMetric[metric] = new Set<number>()
        for (const it of arr) {
          const dt = new Date(it.time)
          const h = dt.getUTCHours()
          hoursGlobal.add(h)
          for (const metric of metrics) {
            const v = it[metric] as number
            if (typeof v === "number" && !Number.isNaN(v)) hoursByMetric[metric].add(h)
          }
        }
        const missingHours: number[] = []
        for (let h = 0; h < 24; h++) if (!hoursGlobal.has(h)) missingHours.push(h)
        const perMetricMissing: Record<string, number[]> = {}
        for (const metric of metrics) {
          const set = hoursByMetric[metric]
          const miss: number[] = []
          for (let h = 0; h < 24; h++) if (!set.has(h)) miss.push(h)
          perMetricMissing[metric] = miss
        }
        coverageMeta[categories[idx]] = { type: "day", missingHours, perMetricMissing }
      } else if (aggregation === "week") {
        const dayMapGlobal = new Map<string, Set<number>>()
        const dayMapByMetric: Record<string, Map<string, Set<number>>> = {}
        for (const metric of metrics) dayMapByMetric[metric] = new Map<string, Set<number>>()
        for (const it of arr) {
          const dt = new Date(it.time)
          const keyDay = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`
          if (!dayMapGlobal.has(keyDay)) dayMapGlobal.set(keyDay, new Set<number>())
          dayMapGlobal.get(keyDay)!.add(dt.getUTCHours())
          for (const metric of metrics) {
            const v = it[metric] as number
            if (typeof v === "number" && !Number.isNaN(v)) {
              if (!dayMapByMetric[metric].has(keyDay)) dayMapByMetric[metric].set(keyDay, new Set<number>())
              dayMapByMetric[metric].get(keyDay)!.add(dt.getUTCHours())
            }
          }
        }
        const [wy, wm, wd] = k.split("-").map(Number)
        const weekStart = new Date(Date.UTC(wy, wm, wd))
        const allDays: string[] = []
        for (let off = 0; off < 7; off++) {
          const ddt = new Date(weekStart)
          ddt.setUTCDate(weekStart.getUTCDate() + off)
          const ds = `${ddt.getUTCFullYear()}-${String(ddt.getUTCMonth() + 1).padStart(2, "0")}-${String(ddt.getUTCDate()).padStart(2, "0")}`
          allDays.push(ds)
        }
        const incompleteDays: string[] = []
        for (const ds of allDays) {
          const setH = dayMapGlobal.get(ds)
          if (!setH || setH.size < 24) incompleteDays.push(ds)
        }
        const perMetricIncomplete: Record<string, string[]> = {}
        for (const metric of metrics) {
          const map = dayMapByMetric[metric]
          const inc: string[] = []
          for (const ds of allDays) {
            const setH = map.get(ds)
            if (!setH || setH.size < 24) inc.push(ds)
          }
          perMetricIncomplete[metric] = inc
        }
        incompleteDays.sort()
        for (const k2 of Object.keys(perMetricIncomplete)) perMetricIncomplete[k2].sort()
        coverageMeta[categories[idx]] = { type: "week", incompleteDays, perMetricIncomplete }
      }
    })

    return { categories, seriesMap, coverageMeta, bucketStarts }
  }, [data, metrics, aggregation])

  // Imputation helpers (index-based over aggregated buckets)
  const imputedSeriesMap = useMemo(() => {
    const out: Record<string, Record<string, (number | null)[]>> = {}
    if (imputationMethods.size === 0) return out

    const knnImpute = (arr: (number | null)[], k = 4): (number | null)[] => {
      const n = arr.length
      const res = new Array(n).fill(null) as (number | null)[]
      for (let i = 0; i < n; i++) {
        if (arr[i] != null) continue
        const candidates: Array<{ d: number; v: number }> = []
        for (let j = 0; j < n; j++) {
          if (arr[j] == null) continue
          candidates.push({ d: Math.abs(j - i), v: arr[j] as number })
        }
        candidates.sort((a, b) => a.d - b.d)
        const pick = candidates.slice(0, Math.min(k, candidates.length))
        if (!pick.length) continue
        let num = 0
        let den = 0
        for (const c of pick) {
          const w = 1 / (c.d + 1)
          num += c.v * w
          den += w
        }
        res[i] = den > 0 ? num / den : null
      }
      return res
    }

    const linearImpute = (arr: (number | null)[]): (number | null)[] => {
      const n = arr.length
      const res = new Array(n).fill(null) as (number | null)[]
      for (let i = 0; i < n; i++) {
        if (arr[i] != null) continue
        let p = i - 1
        while (p >= 0 && arr[p] == null) p--
        let q = i + 1
        while (q < n && arr[q] == null) q++
        if (p >= 0 && q < n) {
          const vp = arr[p] as number
          const vq = arr[q] as number
          const t = (i - p) / (q - p)
          res[i] = vp + t * (vq - vp)
        } else if (p >= 0) {
          res[i] = arr[p]
        } else if (q < n) {
          res[i] = arr[q]
        }
      }
      return res
    }

    const movingImpute = (arr: (number | null)[], win = 3): (number | null)[] => {
      const n = arr.length
      const res = new Array(n).fill(null) as (number | null)[]
      for (let i = 0; i < n; i++) {
        if (arr[i] != null) continue
        let sum = 0
        let cnt = 0
        for (let d = -win; d <= win; d++) {
          if (d === 0) continue
          const j = i + d
          if (j < 0 || j >= n) continue
          if (arr[j] == null) continue
          sum += arr[j] as number
          cnt++
        }
        if (cnt > 0) res[i] = sum / cnt
      }
      return res
    }

    for (const m of metrics) {
      const base = seriesMap[m]
      if (!base) continue
      out[m] = {}
      for (const method of Array.from(imputationMethods)) {
        if (method === "pristi" || method === "sdagrin" || method === "cofill") continue // se manejan aparte
        const series = computeImputationFor(base, method)
        // Only at missing slots
        out[m][method] = base.map((v, i) => (v == null ? (series[i] as number | null) : null))
      }
    }
    return out
  }, [seriesMap, metrics, imputationMethods, aggregation])

  // Cargar imputación pristi por métrica (solo buckets faltantes) usando API
  useEffect(() => {
    const run = async () => {
      if (!imputationMethods.has("pristi")) {
        setpristiImputed({})
        return
      }
      const next: Record<string, (number | null)[]> = {}
      for (const m of metrics) {
        const base = seriesMap[m]
        if (!base) continue
        try {
          const points = bucketStarts.map((d, idx) => ({ time: d.toISOString(), value: base[idx] }))
          const imp = await imputeWithPristi(points, m)
          next[m] = base.map((v, i) => (v == null ? (imp[i] as number | null) : null))
        } catch (err) {
          console.warn("pristi imputación falló para", m, err)
        }
      }
      setpristiImputed(next)
    }
    run()
  }, [imputationMethods, metrics, seriesMap, bucketStarts])

  // Cargar imputación Cofill (modelo único model.pth en /public/models/cofill)
  useEffect(() => {
    const run = async () => {
      if (!imputationMethods.has("cofill")) {
        setCofillImputed({})
        return
      }
      const next: Record<string, (number | null)[]> = {}
      for (const m of metrics) {
        const base = seriesMap[m]
        if (!base) continue
        try {
          const points = bucketStarts.map((d, idx) => ({ time: d.toISOString(), value: base[idx] }))
          const imp = await imputeWithCofill(points, "model.pth")
          const values = imp && imp.length === base.length ? imp : computeImputationFor(base, "linear")
          next[m] = base.map((v, i) => (v == null ? (values[i] as number | null) : null))
        } catch (err) {
          console.warn("Cofill imputación falló para", m, err)
        }
      }
      setCofillImputed(next)
    }
    run()
  }, [imputationMethods, metrics, seriesMap, bucketStarts])

  // Cargar imputación SdaGrin por métrica (modelo único model.ckpt)
  useEffect(() => {
    const run = async () => {
      if (!imputationMethods.has("sdagrin")) {
        setSdagrinImputed({})
        return
      }
      const next: Record<string, (number | null)[]> = {}
      for (const m of metrics) {
        const base = seriesMap[m]
        if (!base) continue
        try {
          const points = bucketStarts.map((d, idx) => ({ time: d.toISOString(), value: base[idx] }))
          const imp = await imputeWithSdagrin(points, "model.ckpt")
          const values = imp && imp.length === base.length ? imp : computeImputationFor(base, "linear")
          next[m] = base.map((v, i) => (v == null ? (values[i] as number | null) : null))
        } catch (err) {
          console.warn("SdaGrin imputación falló para", m, err)
        }
      }
      setSdagrinImputed(next)
    }
    run()
  }, [imputationMethods, metrics, seriesMap, bucketStarts])

  const IMPUTATION_COLORS: Record<string, string> = {
    knn: "#10b981",
    linear: "#ec4899",
    moving: "#06b6d4",
    pristi: "#111827",
    sdagrin: "#4b5563",
    cofill: "#0ea5e9",
  }

  useEffect(() => {
    const unsub = highlightSync.subscribe(setHighlight)
    return () => unsub()
  }, [])

  useEffect(() => {
    // Sync visible metrics when metrics prop changes (keep previously selected where possible)
    setVisibleMetrics((prev) => {
      const next = new Set<string>()
      for (const m of metrics) if (prev.has(m)) next.add(m)
      if (next.size === 0) return new Set(metrics)
      return next
    })
  }, [metrics])

  const rangeForGranularity = (start: Date) => {
    const s = start.getTime()
    if (highlight.granularity === "week") return { start, end: new Date(s + 7 * 24 * 3600 * 1000 - 1) }
    if (highlight.granularity === "month") {
      const monthEnd = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1))
      return { start, end: new Date(monthEnd.getTime() - 1) }
    }
    return { start, end: new Date(s + 24 * 3600 * 1000 - 1) }
  }

  useEffect(() => {
    if (!containerRef.current) return
    if (!chartRef.current) {
      chartRef.current = echarts.init(containerRef.current)
    }

    // Preservar estado actual de zoom si existe en la instancia
    let preservedZoom = dataZoomStateRef.current
    const currentOpt = chartRef.current?.getOption()
    const dz = (currentOpt as any)?.dataZoom?.[0]
    if (dz && typeof dz.start === "number" && typeof dz.end === "number") {
      preservedZoom = { start: dz.start, end: dz.end }
      dataZoomStateRef.current = preservedZoom
    }

    const methodLabels: Record<string, string> = {
      knn: "KNN",
      linear: "Lineal",
      moving: "Promedio móvil",
      pristi: "PrisTI",
      sdagrin: "SdaGrin",
      cofill: "Cofill",
    }
    const legendSelected: Record<string, boolean> = {}
    const legendData: string[] = []
    for (const m of metrics) {
      const name = METRIC_LABELS[m] || m
      legendData.push(name)
      legendSelected[name] = visibleMetrics.has(m)
    }

    const option: echarts.EChartsOption = {
      animation: false,
      tooltip: {
        trigger: "axis",
        formatter: (params: any) => {
          if (!Array.isArray(params) || params.length === 0) return ""
          const first = params[0]
          if (!first || typeof first.dataIndex !== "number") return ""
          const idx = first.dataIndex
          if (idx < 0 || idx >= categories.length) return ""
          const cat = categories[idx]
          const lines: string[] = [cat]
          for (const m of metrics) {
            const label = METRIC_LABELS[m] || m
            const base = seriesMap[m]
            if (!base || idx >= base.length) continue
            const baseVal = base?.[idx]
            const hasVal = baseVal != null && !Number.isNaN(baseVal as number)
            lines.push(
              `${label}: ${
                hasVal ? `<span style="color:${METRIC_COLORS[m] || "#111"}"><b>${Number(baseVal).toFixed(2)}</b></span>` : "Faltante"
              }`,
            )
            if (!hasVal) {
              const perMetric: Record<string, (number | null)[] | undefined> = { ...(imputedSeriesMap[m] || {}) }
              if (pristiImputed[m]) perMetric["pristi"] = pristiImputed[m]
              if (sdagrinImputed[m]) perMetric["sdagrin"] = sdagrinImputed[m]
              if (cofillImputed[m]) perMetric["cofill"] = cofillImputed[m]
              for (const method of Object.keys(perMetric)) {
                const v = perMetric[method]?.[idx]
                if (v == null || Number.isNaN(v as number)) continue
                const methLabel = methodLabels[method] || method
                const color = IMPUTATION_COLORS[method] || "#666"
                lines.push(`${label} (${methLabel}): <span style="color:${color}"><b>${Number(v).toFixed(2)}</b></span>`)
              }
            }
          }
          return lines.join("<br/>")
        },
      },
      legend: {
        data: legendData,
        top: 20,
        selected: legendSelected,
      },
      grid: { left: "10%", right: "5%", bottom: "15%", top: 60 },
      xAxis: {
        type: "category",
        data: categories,
        boundaryGap: false,
        axisLine: { onZero: false },
        splitLine: { show: false },
      },
      yAxis: { type: "value", scale: true, splitArea: { show: true } },
      dataZoom: [
        { type: "inside", start: preservedZoom.start, end: preservedZoom.end },
        { show: true, type: "slider", top: "90%", start: preservedZoom.start, end: preservedZoom.end },
      ],
      series: [
        // Series por métrica (no se eliminan para que la leyenda siga mostrándolas)
        ...metrics.flatMap((m) => {
          const name = METRIC_LABELS[m] || m
          const color = METRIC_COLORS[m] || undefined
          const arr = seriesMap[m]
          if (!arr) return [] // si no hay datos de serie, no generar series para evitar errores en tooltip
          const isVisible = visibleMetrics.has(m)

          const out: echarts.SeriesOption[] = [
            {
              name,
              type: "line",
              smooth: true,
              showSymbol: false,
              itemStyle: { color, opacity: isVisible ? 1 : 0 },
              lineStyle: { width: 2, opacity: isVisible ? (showMissing ? 0.25 : 0.95) : 0 },
              data: arr,
              connectNulls: false,
              z: 2,
              silent: !isVisible,
              emphasis: { disabled: !isVisible },
            },
          ]

          // Conectores punteados entre puntos adyacentes a huecos (solo horas y visible)
          if (aggregation === "hour" && showMissing && isVisible) {
            const n = arr.length
            let i = 0
            while (i < n) {
              if (arr[i] == null) {
                let p = i - 1
                while (p >= 0 && arr[p] == null) p--
                let q = i + 1
                while (q < n && arr[q] == null) q++
                if (p >= 0 && q < n) {
                  out.push({
                    name: `${name} (faltantes)`,
                    type: "line",
                    showSymbol: false,
                    lineStyle: { type: "dotted", color: "#0f172a", width: 1 },
                    data: new Array(n).fill(null).map((_, idx) => {
                      if (idx === p || idx === q) return arr[idx]
                      return null
                    }),
                    z: 1,
                    silent: true,
                  })
                  i = q
                  continue
                }
              }
              i++
            }
          }

          // Indicadores de faltantes: para día/semana usamos cobertura; para hora marcamos nulos directos
          if (isVisible && showMissing && aggregation === "hour") {
            const hourDiamonds: Array<{ value: [string, number] }> = []
            for (let i = 0; i < categories.length; i++) {
              if (arr[i] == null) {
                // Ubicar el diamante a la altura más cercana (prev o next valor observado)
                let y = 0
                let p = i - 1
                while (p >= 0 && arr[p] == null) p--
                if (p >= 0 && typeof arr[p] === "number" && isFinite(arr[p] as number)) y = arr[p] as number
                if (y === 0) {
                  let q = i + 1
                  while (q < arr.length && arr[q] == null) q++
                  if (q < arr.length && typeof arr[q] === "number" && isFinite(arr[q] as number)) y = arr[q] as number
                }
                hourDiamonds.push({ value: [categories[i], y] })
              }
            }
            if (hourDiamonds.length) {
              out.push({
                name: `${name} faltante`,
                type: "scatter",
                data: hourDiamonds,
                symbol: "diamond",
                symbolSize: 10,
                itemStyle: { color: "#f59e0b", borderColor: "#a16207", borderWidth: 1 },
                z: 3,
                silent: true,
                tooltip: { show: false },
              })
            }
          } else if (isVisible && showMissing && (aggregation === "day" || aggregation === "week")) {
            const diamondPoints: Array<{ value: [string, number] }> = []
            for (let i = 0; i < categories.length; i++) {
              const cat = categories[i]
              const meta = coverageMeta[cat]
              if (!meta) continue
              if (aggregation === "day" && meta?.type === "day") {
                const miss = meta.perMetricMissing?.[m] as number[] | undefined
                if (miss && miss.length > 0) {
                  const y = typeof arr[i] === "number" && isFinite(arr[i] as number) ? (arr[i] as number) : 0
                  diamondPoints.push({ value: [cat, y] })
                }
              } else if (aggregation === "week" && meta?.type === "week") {
                const inc = meta.perMetricIncomplete?.[m] as string[] | undefined
                if (inc && inc.length > 0) {
                  const y = typeof arr[i] === "number" && isFinite(arr[i] as number) ? (arr[i] as number) : 0
                  diamondPoints.push({ value: [cat, y] })
                }
              }
            }
            if (diamondPoints.length) {
              out.push({
                name: `${name} incompleto`,
                type: "scatter",
                data: diamondPoints,
                symbol: "diamond",
                symbolSize: 10,
                itemStyle: { color: "#f59e0b", borderColor: "#a16207", borderWidth: 1 },
                z: 3,
                silent: true,
                tooltip: { show: false },
              })
            }
          }

          // Series de imputación (solo visible)
          if (imputationMethods.size > 0 && isVisible) {
            const allowed = imputationMethods
            const perMetric: Record<string, (number | null)[] | undefined> = {}
            for (const method of ["knn", "linear", "moving", "pristi", "sdagrin", "cofill"] as ImputationMethod[]) {
              if (!allowed.has(method)) continue
              if (method === "pristi" && pristiImputed[m]) perMetric[method] = pristiImputed[m]
              else if (method === "sdagrin" && sdagrinImputed[m]) perMetric[method] = sdagrinImputed[m]
              else if (method === "cofill" && cofillImputed[m]) perMetric[method] = cofillImputed[m]
              else if (imputedSeriesMap[m]?.[method]) perMetric[method] = imputedSeriesMap[m][method]
            }
            for (const method of Object.keys(perMetric) as ImputationMethod[]) {
              const imp = perMetric[method]
              if (imp && imp.some((v) => v != null)) {
                const display = arr.map((v, i) => {
                  if (v == null) return imp[i]
                  const prevMissing = i > 0 && arr[i - 1] == null
                  const nextMissing = i < arr.length - 1 && arr[i + 1] == null
                  return prevMissing || nextMissing ? v : null
                })
                out.push({
                  name: methodLabels[method] || method,
                  type: "line",
                  smooth: true,
                  showSymbol: false,
                  data: display,
                  connectNulls: false,
                  lineStyle: { type: "dashed", color: IMPUTATION_COLORS[method], width: 2, opacity: 0.95 },
                  z: 4,
                } as echarts.SeriesOption)
              }
            }
          }

          return out
        }),
      ],
    }

    // Pausar eventos de puntero y tooltip mientras se hace el merge para evitar getRawIndex
    ignorePointerRef.current = true
    chartRef.current.dispatchAction({ type: "updateAxisPointer", currTrigger: "leave" })
    chartRef.current.dispatchAction({ type: "hideTip" })
    chartRef.current.setOption(option, { notMerge: false, replaceMerge: ["series"], lazyUpdate: true })
    // Rehabilitar puntero en el siguiente frame
    requestAnimationFrame(() => {
      ignorePointerRef.current = false
    })

    const ro = new ResizeObserver(() => {
      chartRef.current?.resize()
    })
    ro.observe(containerRef.current)

    const handleLegendSelect = (evt: any) => {
      const clickedName = evt?.name as string | undefined
      if (!clickedName) return
      const metricKey = metrics.find((m) => (METRIC_LABELS[m] || m) === clickedName)
      const isSelected = evt?.selected?.[clickedName]

      // Si es una métrica base
      if (metricKey) {
        setVisibleMetrics((prev) => {
          const next = new Set(prev)
          if (isSelected) {
            next.add(metricKey)
            return next
          }
          if (next.size <= 1) return prev // no dejar sin métricas
          next.delete(metricKey)
          return next
        })
      }
    }
    chartRef.current.on("legendselectchanged", handleLegendSelect)

    // Emit global highlight on hover (throttled and guarded to avoid loops)
    const handlePointer = (evt: any) => {
      if (ignorePointerRef.current) return
      const idx = evt?.seriesData?.[0]?.dataIndex ?? evt?.dataIndex
      if (idx === undefined || idx === null) return
      if (lastHoverIdxRef.current === idx) return
      lastHoverIdxRef.current = idx
      const start = bucketStarts[idx]
      if (!start) return
      const { end } = rangeForGranularity(start)
      if (pointerRafRef.current) cancelAnimationFrame(pointerRafRef.current)
      pointerRafRef.current = requestAnimationFrame(() => {
        highlightSync.setRange(start, end)
      })
    }
    chartRef.current.on("updateAxisPointer", handlePointer)
    const handleDataZoom = (evt: any) => {
      if (evt?.batch && evt.batch[0]) {
        const { start, end } = evt.batch[0]
        if (typeof start === "number" && typeof end === "number") {
          dataZoomStateRef.current = { start, end }
        }
      } else if (typeof evt?.start === "number" && typeof evt?.end === "number") {
        dataZoomStateRef.current = { start: evt.start, end: evt.end }
      }
    }
    chartRef.current.on("dataZoom", handleDataZoom)

    return () => {
      ro.disconnect()
      chartRef.current?.off("updateAxisPointer", handlePointer)
      chartRef.current?.off("dataZoom", handleDataZoom)
      chartRef.current?.off("legendselectchanged", handleLegendSelect)
      if (pointerRafRef.current) cancelAnimationFrame(pointerRafRef.current)
      lastHoverIdxRef.current = null
    }
  }, [
    categories,
    seriesMap,
    metrics,
    aggregation,
    showMissing,
    imputationMethods,
    bucketStarts,
    highlight.granularity,
    visibleMetrics,
    pristiImputed,
    sdagrinImputed,
    cofillImputed,
  ])

  // React to global highlight: show tip aligned
  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    if (!highlight.enabled || !highlight.range) {
      ignorePointerRef.current = false
      chart.dispatchAction({ type: "hideTip" })
      return
    }
    const idx = bucketStarts.findIndex((start) => {
      const end = rangeForGranularity(start).end
      return highlight.range && start.getTime() <= highlight.range.end.getTime() && end.getTime() >= highlight.range.start.getTime()
    })
    if (idx < 0) return
    ignorePointerRef.current = true
    chart.dispatchAction({
      type: "showTip",
      dataIndex: idx,
    })
    requestAnimationFrame(() => {
      ignorePointerRef.current = false
    })
  }, [highlight, bucketStarts])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 items-center">
        <span className="text-sm">Agregación:</span>
        {["hour", "day", "week"].map((agg) => (
          <Button
            key={agg}
            type="button"
            size="sm"
            variant={aggregation === agg ? "default" : "outline"}
            onClick={() => setAggregation(agg as Aggregation)}
          >
            {agg === "hour" ? "Hora" : agg === "day" ? "Día" : "Semana"}
          </Button>
        ))}
        <div className="ml-2" />
        <Button type="button" size="sm" variant={showMissing ? "default" : "outline"} onClick={() => setShowMissing((v) => !v)}>
          {showMissing ? "Ocultar faltantes" : "Ver valores faltantes"}
        </Button>
        <div className="relative ml-2">
          <Button
            type="button"
            size="sm"
            variant={imputationMethods.size ? "default" : "outline"}
            onClick={() => setShowImpMenu((v) => !v)}
          >
            {imputationMethods.size ? `Imputación (${imputationMethods.size})` : "Imputación"}
          </Button>
          {showImpMenu && (
            <div className="absolute z-20 mt-2 w-56 bg-white border border-gray-200 rounded shadow p-2">
              {[
                { key: "knn", label: "KNN" },
                { key: "linear", label: "Interpolación lineal" },
                { key: "moving", label: "Promedio móvil" },
                { key: "pristi", label: "PrisTI*" },
                { key: "sdagrin", label: "SdaGrin*" },
                { key: "cofill", label: "Cofill*" },
              ].map((opt) => (
                <label key={opt.key} className="flex items-center gap-2 px-2 py-1 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={imputationMethods.has(opt.key as ImputationMethod)}
                    onChange={(e) => {
                      setImputationMethods((prev) => {
                        const next = new Set(prev)
                        if (e.target.checked) next.add(opt.key as ImputationMethod)
                        else next.delete(opt.key as ImputationMethod)
                        return next
                      })
                    }}
                  />
                  <span className="inline-block w-3 h-3 rounded" style={{ background: IMPUTATION_COLORS[opt.key as keyof typeof IMPUTATION_COLORS] }} />
                  <span>{opt.label}</span>
                </label>
              ))}
              <p className="mt-1 border-t border-gray-100 px-2 pt-2 text-[11px] leading-snug text-gray-500">
                * En la demo pública estos modelos de deep learning se aproximan en el servidor (sin GPU ni pesos entrenados).
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="border border-border rounded-md">
        <button
          type="button"
          className="w-full flex items-center justify-between px-3 py-2 text-sm font-semibold text-foreground hover:bg-muted/60 transition"
          onClick={() => setShowImputationPanel((v) => !v)}
        >
          <span>Métrica de imputación</span>
          <span className="text-xs text-muted-foreground">{showImputationPanel ? "Ocultar" : "Mostrar"}</span>
        </button>
        {showImputationPanel && (
          <div className="p-3 bg-muted/40 border-t border-border">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="text-xs uppercase tracking-wide text-muted-foreground">Entidad seleccionada</div>
                <div className="text-sm font-semibold text-foreground">
                  {selectedStationName || "Estación / distrito / ciudad no seleccionada"}
                </div>
                <div className="text-xs text-muted-foreground">
                  Selecciona el método para descargar el CSV con datos imputados.
                </div>
              </div>
              <div className="flex flex-col gap-2 sm:items-end">
                <select
                  className="border border-border rounded px-3 py-2 text-sm bg-background"
                  value={downloadMethod ?? ""}
                  onChange={(e) => setDownloadMethod((e.target.value || null) as ImputationMethod | null)}
                >
                  <option value="">Elige método de imputación</option>
                  <option value="knn">KNN</option>
                  <option value="linear">Interpolación lineal</option>
                  <option value="moving">Promedio móvil</option>
                  <option value="pristi">PrisTI </option>
                  <option value="sdagrin">SdaGrin</option>
                  <option value="cofill">Cofill </option>
                </select>
                <Button
                  type="button"
                  size="sm"
                  disabled={!downloadMethod || downloading}
                  onClick={async () => {
                    if (!downloadMethod) return
                    setDownloading(true)
                    try {
                      const filled: Record<string, (number | null)[]> = {}
                      for (const m of metrics) {
                        const base = seriesMap[m]
                        if (!base) continue
                        let imp: (number | null)[] | undefined
                        if (downloadMethod === "pristi") imp = pristiImputed[m]
                        else if (downloadMethod === "sdagrin") imp = sdagrinImputed[m]
                        else if (downloadMethod === "cofill") imp = cofillImputed[m]
                        else imp = computeImputationFor(base, downloadMethod)
                        if (!imp || imp.length !== base.length) {
                          // fallback seguro si no hay imputación disponible
                          imp = computeImputationFor(base, "linear")
                        }
                        filled[m] = base.map((v, i) => (v != null ? v : imp?.[i] ?? null))
                      }
                      const headers = ["time", ...metrics]
                      const rows = bucketStarts.map((d, idx) => {
                        const cells = [d.toISOString()]
                        for (const m of metrics) {
                          const v = filled[m]?.[idx]
                          cells.push(v == null || Number.isNaN(v as number) ? "" : String(v))
                        }
                        return cells.join(",")
                      })
                      const csv = [headers.join(","), ...rows].join("\n")
                      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
                      const url = URL.createObjectURL(blob)
                      const a = document.createElement("a")
                      a.href = url
                      const label = selectedStationName ? selectedStationName.replace(/\s+/g, "_") : "seleccion"
                      a.download = `imputacion_${label}_${downloadMethod}.csv`
                      a.click()
                      URL.revokeObjectURL(url)
                    } catch (err) {
                      console.error("Error generando CSV imputado", err)
                    } finally {
                      setDownloading(false)
                    }
                  }}
                >
                  {downloading ? "Generando..." : "Descargar CSV imputado"}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div ref={containerRef} style={{ width: "100%", height: 480 }} />
    </div>
  )
}
