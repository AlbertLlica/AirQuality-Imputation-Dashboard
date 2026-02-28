"use client"

import React, { useEffect, useMemo, useRef, useState } from "react"
import * as echarts from "echarts"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { getMetricColor } from "@/lib/chart-colors"
import { highlightSync, type HighlightState } from "@/lib/highlight-sync"
import type { AirQualityData } from "@/types"

const METRICS = [
  { value: "PM25_Concentration", label: "PM2.5", unit: "μg/m³" },
  { value: "PM10_Concentration", label: "PM10", unit: "μg/m³" },
  { value: "NO2_Concentration", label: "NO2", unit: "μg/m³" },
  { value: "CO_Concentration", label: "CO", unit: "mg/m³" },
  { value: "O3_Concentration", label: "O3", unit: "μg/m³" },
  { value: "SO2_Concentration", label: "SO2", unit: "μg/m³" },
] as const

const monthShort = new Intl.DateTimeFormat("es", { month: "short" })
const monthLong = new Intl.DateTimeFormat("es", { month: "long" })

type MetricKey = (typeof METRICS)[number]["value"]

interface SparkboxLiteProps {
  data: AirQualityData[]
  defaultMetric?: MetricKey
}

interface MonthlyBoxStat {
  monthIndex: number
  monthLabel: string
  fullLabel: string
  rangeStart: number
  rangeEnd: number
  min: number
  q1: number
  median: number
  q3: number
  max: number
  mean: number
  count: number
}

interface SummaryStats {
  totalCount: number
  validCount: number
  missingCount: number
  min: number
  max: number
  mean: number
  median: number
}

const computeQuantileSorted = (sorted: number[], percentile: number) => {
  if (!sorted.length) return NaN
  if (sorted.length === 1) return sorted[0]
  const pos = (sorted.length - 1) * percentile
  const lower = Math.floor(pos)
  const upper = Math.ceil(pos)
  if (lower === upper) return sorted[lower]
  const weight = pos - lower
  return sorted[lower] * (1 - weight) + sorted[upper] * weight
}

type CoreBoxStats = Omit<MonthlyBoxStat, "monthIndex" | "monthLabel" | "fullLabel" | "rangeStart" | "rangeEnd">

const computeBoxStats = (values: number[]): CoreBoxStats | null => {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const min = sorted[0]
  const max = sorted[sorted.length - 1]
  const median = computeQuantileSorted(sorted, 0.5)
  const q1 = computeQuantileSorted(sorted, 0.25)
  const q3 = computeQuantileSorted(sorted, 0.75)
  const sum = sorted.reduce((acc, value) => acc + value, 0)
  const mean = sum / sorted.length
  return {
    min,
    q1,
    median,
    q3,
    max,
    mean,
    count: sorted.length,
  }
}

const toRgba = (hex: string, alpha: number) => {
  const normalized = hex.replace("#", "")
  if (normalized.length !== 6) return hex
  const bigint = parseInt(normalized, 16)
  const r = (bigint >> 16) & 255
  const g = (bigint >> 8) & 255
  const b = bigint & 255
  return `rgba(${r},${g},${b},${alpha})`
}

export default function SparkboxLite({ data, defaultMetric = "PM25_Concentration" }: SparkboxLiteProps) {
  const chartRef = useRef<HTMLDivElement>(null)
  const chartInstanceRef = useRef<echarts.ECharts | null>(null)
  const resizeObserverRef = useRef<ResizeObserver | null>(null)
  const ignorePointerRef = useRef(false)
  const lastHoverIdxRef = useRef<number | null>(null)
  const pointerRafRef = useRef<number | null>(null)
  const lastEmitTsRef = useRef<number>(0)
  const EMIT_THROTTLE_MS = 150
  const [highlight, setHighlight] = useState<HighlightState>({ enabled: false, granularity: "day", range: null })

  const years = useMemo(() => {
    const yearSet = new Set<number>()
    data.forEach((entry) => {
      const time = entry.time
      if (time instanceof Date && !Number.isNaN(time.getTime())) {
        yearSet.add(time.getFullYear())
      }
    })
    return Array.from(yearSet).sort((a, b) => a - b)
  }, [data])

  const [metric, setMetric] = useState<MetricKey>(defaultMetric)
  const [year, setYear] = useState<number>(() => (years.length ? years[years.length - 1] : new Date().getFullYear()))
  const [activeMonthKey, setActiveMonthKey] = useState<number | null>(null)

  useEffect(() => {
    if (years.length && !years.includes(year)) {
      setYear(years[years.length - 1])
    }
  }, [years, year])

  const metricInfo = useMemo(() => METRICS.find((m) => m.value === metric) ?? METRICS[0], [metric])
  const baseColor = getMetricColor(metric) ?? "#2563eb"

  const { monthlyStats, summary, rawSeries } = useMemo(() => {
    const monthValueMap = new Map<number, number[]>()
    let totalCount = 0
    let missingCount = 0
    const allValues: number[] = []
    const rawSeries: [number, number][] = []

    data.forEach((entry) => {
      const time = entry.time
      if (!(time instanceof Date) || Number.isNaN(time.getTime())) return
      if (time.getFullYear() !== year) return

      totalCount += 1
      const rawValue = entry[metric as keyof AirQualityData] as unknown
      const num = typeof rawValue === "number" ? rawValue : Number(rawValue)
      if (num === null || Number.isNaN(num)) {
        missingCount += 1
        return
      }

      const month = time.getMonth()
      const values = monthValueMap.get(month)
      if (values) {
        values.push(num)
      } else {
        monthValueMap.set(month, [num])
      }
      allValues.push(num)
      rawSeries.push([time.getTime(), num])
    })

    const stats: MonthlyBoxStat[] = []

    monthValueMap.forEach((values, month) => {
      const box = computeBoxStats(values)
      if (!box) return
      const monthDate = new Date(year, month, 1)
      const nextMonth = new Date(year, month + 1, 1)
      stats.push({
        ...box,
        monthIndex: month,
        monthLabel: capitalize(monthShort.format(monthDate)),
        fullLabel: `${capitalize(monthLong.format(monthDate))} ${year}`,
        rangeStart: monthDate.getTime(),
        rangeEnd: nextMonth.getTime(),
      })
    })

    stats.sort((a, b) => a.monthIndex - b.monthIndex)

    const summaryStats: SummaryStats = {
      totalCount,
      validCount: allValues.length,
      missingCount,
      min: allValues.length ? Math.min(...allValues) : 0,
      max: allValues.length ? Math.max(...allValues) : 0,
      mean: allValues.length ? allValues.reduce((acc, v) => acc + v, 0) / allValues.length : 0,
      median: allValues.length
        ? computeQuantileSorted([...allValues].sort((a, b) => a - b), 0.5)
        : 0,
    }

    rawSeries.sort((a, b) => a[0] - b[0])

    return { monthlyStats: stats, summary: summaryStats, rawSeries }
  }, [data, metric, year])

  useEffect(() => {
    if (!monthlyStats.length) {
      setActiveMonthKey(null)
      return
    }
    setActiveMonthKey((current) => {
      if (current !== null && monthlyStats.some((stat) => stat.rangeStart === current)) {
        return current
      }
      return monthlyStats[monthlyStats.length - 1].rangeStart
    })
  }, [monthlyStats])

  // Subscribe to global highlight
  useEffect(() => {
    const unsub = highlightSync.subscribe(setHighlight)
    return () => unsub()
  }, [])

  const coverage = useMemo(() => {
    if (!summary.totalCount) return 0
    return (summary.validCount / summary.totalCount) * 100
  }, [summary.totalCount, summary.validCount])

  const activeStat = useMemo(() => {
    if (!monthlyStats.length) return null
    if (activeMonthKey === null) return monthlyStats[monthlyStats.length - 1]
    return (
      monthlyStats.find((stat) => stat.rangeStart === activeMonthKey) ??
      monthlyStats[monthlyStats.length - 1]
    )
  }, [activeMonthKey, monthlyStats])

  const activeIndex = activeStat
    ? monthlyStats.findIndex((stat) => stat.rangeStart === activeStat.rangeStart)
    : -1

  const previousStat = activeIndex > 0 ? monthlyStats[activeIndex - 1] : null

  const trend = activeStat && previousStat ? activeStat.mean - previousStat.mean : null

  const chartOption = useMemo(() => {
    if (!monthlyStats.length) return null

    const markAreaData = monthlyStats.map((stat) => [
      { name: stat.monthLabel, xAxis: stat.rangeStart, yAxis: stat.q1 },
      { xAxis: stat.rangeEnd, yAxis: stat.q3 },
    ])

    const meanSeriesData = monthlyStats.map((stat) => [
      stat.rangeStart + (stat.rangeEnd - stat.rangeStart) / 2,
      Number(stat.mean.toFixed(3)),
    ])

    const medianSeriesData = monthlyStats.map((stat) => [
      stat.rangeStart + (stat.rangeEnd - stat.rangeStart) / 2,
      Number(stat.median.toFixed(3)),
    ])

    const q1SeriesData = monthlyStats.flatMap((stat) => [
      [stat.rangeStart, Number(stat.q1.toFixed(3))],
      [stat.rangeEnd, Number(stat.q1.toFixed(3))],
    ])

    const q3SeriesData = monthlyStats.flatMap((stat) => [
      [stat.rangeStart, Number(stat.q3.toFixed(3))],
      [stat.rangeEnd, Number(stat.q3.toFixed(3))],
    ])

    const monthBoundaries = monthlyStats
      .map((stat) => stat.rangeStart)
      .concat(monthlyStats.length ? [monthlyStats[monthlyStats.length - 1].rangeEnd] : [])

    const minMaxAreaData = monthlyStats.map((stat) => [
      { name: stat.monthLabel, xAxis: stat.rangeStart, yAxis: stat.max },
      { xAxis: stat.rangeEnd, yAxis: stat.min },
    ])

    const q1q3AreaData = monthlyStats.map((stat) => [
      { name: stat.monthLabel, xAxis: stat.rangeStart, yAxis: stat.q3 },
      { xAxis: stat.rangeEnd, yAxis: stat.q1 },
    ])

    return {
      animationDuration: 400,
      animationEasing: "cubicOut",
      grid: {
        top: 48,
        right: 36,
        bottom: 88,
        left: 64,
      },
      tooltip: {
        trigger: "axis",
        axisPointer: {
          type: "cross",
          label: {
            backgroundColor: "rgba(15,23,42,0.85)",
          },
        },
        backgroundColor: "#ffffff",
        borderColor: "rgba(148,163,184,0.35)",
        borderWidth: 1,
        padding: 12,
        textStyle: {
          color: "#0f172a",
          fontSize: 12,
        },
        formatter: (params: any[]) => {
          if (!params || !params.length) return ""
          const axisValue = params[0].axisValue
          const stat = monthlyStats.find(
            (item) => axisValue >= item.rangeStart && axisValue < item.rangeEnd
          )
          const label = stat ? stat.fullLabel : new Date(axisValue).toLocaleDateString("es")

          const lines = [`<div style="font-weight:600;margin-bottom:6px;">${label}</div>`]
          if (stat) {
            lines.push(
              `<div style="display:flex;justify-content:space-between;gap:12px;color:#334155;">
                <span>Mínimo</span>
                <span style="font-weight:600;color:#0f172a;">${stat.min.toFixed(2)} ${metricInfo.unit}</span>
              </div>`
            )
            lines.push(
              `<div style="display:flex;justify-content:space-between;gap:12px;color:#334155;">
                <span>Q1</span>
                <span style="font-weight:600;color:#0f172a;">${stat.q1.toFixed(2)} ${metricInfo.unit}</span>
              </div>`
            )
            lines.push(
              `<div style="display:flex;justify-content:space-between;gap:12px;color:#334155;">
                <span>Mediana</span>
                <span style="font-weight:600;color:#0f172a;">${stat.median.toFixed(2)} ${metricInfo.unit}</span>
              </div>`
            )
            lines.push(
              `<div style="display:flex;justify-content:space-between;gap:12px;color:#334155;">
                <span>Q3</span>
                <span style="font-weight:600;color:#0f172a;">${stat.q3.toFixed(2)} ${metricInfo.unit}</span>
              </div>`
            )
            lines.push(
              `<div style="display:flex;justify-content:space-between;gap:12px;color:#334155;">
                <span>Máximo</span>
                <span style="font-weight:600;color:#0f172a;">${stat.max.toFixed(2)} ${metricInfo.unit}</span>
              </div>`
            )
            lines.push(
              `<div style="display:flex;justify-content:space-between;gap:12px;color:#334155;">
                <span>Promedio</span>
                <span style="font-weight:600;color:#0f172a;">${stat.mean.toFixed(2)} ${metricInfo.unit}</span>
              </div>`
            )
          }

          const rawPoint = params.find((p) => p.seriesName === "Serie real")
          if (rawPoint) {
            lines.push(
              `<div style="margin-top:6px;border-top:1px solid #e2e8f0;padding-top:6px;display:flex;justify-content:space-between;color:#0f172a;">
                <span>Valor puntual</span>
                <span style="font-weight:600;">${Number(rawPoint.data[1]).toFixed(2)} ${metricInfo.unit}</span>
              </div>`
            )
          }

          return lines.join("")
        },
      },
      dataZoom: [
        {
          type: "inside",
          filterMode: "weakFilter",
          minValueSpan: 3600 * 24 * 5,
        },
        {
          type: "slider",
          height: 26,
          bottom: 24,
          filterMode: "weakFilter",
          backgroundColor: "rgba(148,163,184,0.18)",
          dataBackground: {
            lineStyle: {
              color: toRgba(baseColor, 0.45),
            },
            areaStyle: {
              color: toRgba(baseColor, 0.18),
            },
          },
        },
      ],
      xAxis: {
        type: "time",
        axisLabel: {
          color: "#475569",
          fontSize: 12,
          formatter: (value: number) => {
            const date = new Date(value)
            return `${capitalize(monthShort.format(date))}`
          },
        },
        axisLine: {
          lineStyle: {
            color: "#cbd5f5",
          },
        },
        axisTick: { show: false },
        splitLine: {
          show: true,
          lineStyle: {
            color: "#f1f5f9",
          },
        },
      },
      yAxis: {
        type: "value",
        axisLabel: {
          color: "#475569",
          fontSize: 12,
        },
        splitLine: {
          lineStyle: {
            color: "#e2e8f0",
          },
        },
      },
      series: [
        {
          name: "Rango min-max",
          type: "line",
          showSymbol: false,
          lineStyle: { width: 0 },
          data: [],
          silent: true,
          z: 1,
          markArea: {
            silent: true,
            itemStyle: {
              color: toRgba(baseColor, 0.07),
              borderColor: toRgba(baseColor, 0.25),
              borderWidth: 1,
            },
            data: minMaxAreaData,
          },
        },
        {
          name: "Mediana (IQR)",
          type: "line",
          data: medianSeriesData,
          showSymbol: false,
          lineStyle: {
            width: 2,
            color: baseColor,
            opacity: 0.6,
          },
          itemStyle: {
            color: baseColor,
          },
          markArea: {
            silent: true,
            itemStyle: {
              color: toRgba(baseColor, 0.18),
              borderColor: toRgba(baseColor, 0.45),
              borderWidth: 1,
            },
            data: q1q3AreaData,
          },
          markLine: {
            silent: true,
            symbol: "none",
            lineStyle: {
              color: toRgba(baseColor, 0.55),
              width: 1.5,
              type: "solid",
            },
            label: {
              show: false,
            },
            data: monthBoundaries.map((boundary) => ({ xAxis: boundary })),
            z: 2,
          },
        },
        {
          name: "Cuartil superior",
          type: "line",
          data: q3SeriesData,
          showSymbol: false,
          smooth: false,
          lineStyle: {
            width: 1.5,
            color: "#fbbf24",
            type: "dashed",
          },
          z: 3,
        },
        {
          name: "Cuartil inferior",
          type: "line",
          data: q1SeriesData,
          showSymbol: false,
          smooth: false,
          lineStyle: {
            width: 1.5,
            color: "#22d3ee",
            type: "dashed",
          },
          z: 3,
        },
        {
          name: "Serie real",
          type: "line",
          showSymbol: false,
          smooth: false,
          sampling: "lttb",
          lineStyle: {
            width: 1.1,
            color: "#0f172a",
          },
          itemStyle: {
            color: "#0f172a",
          },
          emphasis: {
            focus: "series",
          },
          data: rawSeries,
          z: 4,
        },
        {
          name: "Promedio",
          type: "line",
          showSymbol: true,
          symbol: "circle",
          symbolSize: 6,
          smooth: true,
          lineStyle: {
            width: 2,
            color: toRgba(baseColor, 0.95),
          },
          itemStyle: {
            color: toRgba(baseColor, 0.95),
            borderColor: "#ffffff",
            borderWidth: 1.5,
          },
          z: 5,
          data: meanSeriesData,
        },
      ],
    } as echarts.EChartsOption
  }, [baseColor, metricInfo.unit, monthlyStats, rawSeries])

  useEffect(() => {
    if (!chartRef.current) return
    let chart = chartInstanceRef.current
    if (!chart) {
      chart = echarts.init(chartRef.current)
      chartInstanceRef.current = chart
    }

    if (!chartOption) {
      chart.clear()
      return
    }

    chart.setOption(chartOption, true)
    chart.resize()
  }, [chartOption])

  useEffect(() => {
    const chart = chartInstanceRef.current
    if (!chart || !monthlyStats.length) return

    const handleAxisPointer = (event: any) => {
      if (ignorePointerRef.current) return
      const axisInfo = event?.axesInfo?.[0]
      if (!axisInfo) return
      const rawValue = axisInfo.value
      if (rawValue === undefined || rawValue === null) return
      const value = typeof rawValue === "number" ? rawValue : new Date(rawValue).getTime()
      if (Number.isNaN(value)) return
      const hoveredIdx = monthlyStats.findIndex(
        (stat) => value >= stat.rangeStart && value < stat.rangeEnd
      )
      if (hoveredIdx >= 0) {
        const hovered = monthlyStats[hoveredIdx]
        setActiveMonthKey((current) =>
          current === hovered.rangeStart ? current : hovered.rangeStart
        )
        if (lastHoverIdxRef.current === hoveredIdx) return
        lastHoverIdxRef.current = hoveredIdx
        const now = performance.now()
        if (now - lastEmitTsRef.current < EMIT_THROTTLE_MS) return
        lastEmitTsRef.current = now
        if (pointerRafRef.current) cancelAnimationFrame(pointerRafRef.current)
        pointerRafRef.current = requestAnimationFrame(() => {
          highlightSync.setRange(new Date(hovered.rangeStart), new Date(hovered.rangeEnd))
        })
      }
    }

    const handleGlobalOut = () => {
      if (!monthlyStats.length) {
        setActiveMonthKey(null)
        return
      }
      const fallback = monthlyStats[monthlyStats.length - 1].rangeStart
      setActiveMonthKey((current) => (current === fallback ? current : fallback))
    }

    chart.on("updateAxisPointer", handleAxisPointer)
    chart.on("globalout", handleGlobalOut)

    return () => {
      chart.off("updateAxisPointer", handleAxisPointer)
      chart.off("globalout", handleGlobalOut)
    }
  }, [monthlyStats])

  // React to global highlight (show tip at the matching month window)
  useEffect(() => {
    const chart = chartInstanceRef.current
    if (!chart) return
    if (!highlight.enabled || !highlight.range) {
      ignorePointerRef.current = false
      chart.dispatchAction({ type: "hideTip" })
      return
    }
    const idx = monthlyStats.findIndex(
      (stat) =>
        highlight.range &&
        highlight.range.start.getTime() <= stat.rangeEnd &&
        highlight.range.end.getTime() >= stat.rangeStart
    )
    if (idx < 0) return
    ignorePointerRef.current = true
    chart.dispatchAction({
      type: "showTip",
      seriesIndex: 1, // first data series with points ("Mediana (IQR)")
      dataIndex: idx,
    })
    requestAnimationFrame(() => {
      ignorePointerRef.current = false
    })
  }, [highlight, monthlyStats])

  useEffect(() => {
    const container = chartRef.current
    if (!container) return
    if (!resizeObserverRef.current) {
      resizeObserverRef.current = new ResizeObserver(() => {
        chartInstanceRef.current?.resize()
      })
    }
    resizeObserverRef.current.observe(container)
    return () => {
      resizeObserverRef.current?.disconnect()
      resizeObserverRef.current = null
    }
  }, [])

  useEffect(() => {
    return () => {
      chartInstanceRef.current?.dispose()
      chartInstanceRef.current = null
    }
  }, [])

  return (
    <Card className="w-full border-0 shadow-lg bg-gradient-to-br from-slate-50 via-white to-slate-100 dark:from-slate-900 dark:via-slate-950 dark:to-slate-900">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 md:flex-nowrap">
          <div className="flex items-center gap-1.5">
            <span className="uppercase tracking-wide">Métrica</span>
            <Select value={metric} onValueChange={(value) => setMetric(value as MetricKey)}>
              <SelectTrigger className="h-7 w-36 border-slate-200 bg-white/80 px-2 text-xs backdrop-blur dark:border-slate-800 dark:bg-slate-900/60">
                <SelectValue placeholder="Métrica" />
              </SelectTrigger>
              <SelectContent className="bg-white/95 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl">
                {METRICS.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    <div className="flex items-center gap-2 text-slate-700 dark:text-slate-100">
                      <span className="inline-flex h-2.5 w-2.5 rounded-full" style={{ backgroundColor: getMetricColor(item.value) }} />
                      <span className="text-xs">
                        {item.label} <span className="text-[0.65rem] text-slate-400">({item.unit})</span>
                      </span>
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {years.length > 1 && (
            <div className="flex items-center gap-1.5">
              <span className="uppercase tracking-wide">Año</span>
              <Select value={String(year)} onValueChange={(value) => setYear(Number(value))}>
                <SelectTrigger className="h-7 w-20 border-slate-200 bg-white/80 px-2 text-xs backdrop-blur dark:border-slate-800 dark:bg-slate-900/60">
                  <SelectValue placeholder="Año" />
                </SelectTrigger>
                <SelectContent className="bg-white/95 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl">
                  {years.map((y) => (
                    <SelectItem key={y} value={String(y)}>
                      <span className="text-xs text-slate-700 dark:text-slate-100">{y}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {activeStat && (
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-slate-800 dark:text-white">
                {activeStat.fullLabel}
              </span>
              <span className="text-slate-400">•</span>
              <span className="font-medium text-slate-800 dark:text-slate-100">
                {activeStat.mean.toFixed(2)} {metricInfo.unit}
              </span>
              {trend !== null && (
                <TrendPill value={trend} unit={metricInfo.unit} compact />
              )}
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-5 pt-0">
        {monthlyStats.length === 0 ? (
          <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-white/60 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-300">
            Sin datos válidos para la métrica y año seleccionados.
          </div>
        ) : (
          <>
            <div className="w-full overflow-x-auto">
              <div ref={chartRef} className="h-[320px] min-w-[560px]" />
            </div>

            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <SummaryTile
                title="Cobertura"
                value={`${coverage.toFixed(1)}%`}
                description={`${summary.validCount.toLocaleString()} / ${summary.totalCount.toLocaleString()} registros`}
              />
              <SummaryTile
                title="Promedio"
                value={`${summary.mean.toFixed(2)} ${metricInfo.unit}`}
                description="Promedio anual"
              />
              <SummaryTile
                title="Mediana"
                value={`${summary.median.toFixed(2)} ${metricInfo.unit}`}
                description="Valor central"
              />
              <SummaryTile
                title="Rango"
                value={`${summary.min.toFixed(1)} – ${summary.max.toFixed(1)} ${metricInfo.unit}`}
                description="Mínimo / Máximo"
              />
            </div>

          </>
        )}
      </CardContent>
    </Card>
  )
}

interface SummaryTileProps {
  title: string
  value: string
  description: string
}

const SummaryTile = ({ title, value, description }: SummaryTileProps) => (
  <div className="rounded-lg border border-slate-200 bg-white/70 p-3 shadow-sm backdrop-blur dark:border-slate-800 dark:bg-slate-900/60">
    <p className="text-[0.65rem] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">{title}</p>
    <p className="mt-1 text-base font-semibold text-slate-800 dark:text-slate-100">{value}</p>
    <p className="text-[0.65rem] text-slate-500 dark:text-slate-400">{description}</p>
  </div>
)

const TrendPill = ({ value, unit, compact = false }: { value: number; unit: string; compact?: boolean }) => {
  const positive = value >= 0
  const formatted = `${positive ? "+" : ""}${value.toFixed(2)} ${unit}`
  const sizeClasses = compact ? "px-2 py-0.5 text-xs" : "px-3 py-1 text-sm"
  return (
    <div
      className={`inline-flex items-center gap-2 rounded-full font-medium shadow-sm ${sizeClasses} ${
        positive ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300" : "bg-rose-100 text-rose-700 dark:bg-rose-900/60 dark:text-rose-300"
      }`}
    >
      <span className="text-base">{positive ? "▲" : "▼"}</span>
      <span>{formatted} vs. mes previo</span>
    </div>
  )
}

const capitalize = (value: string) => {
  if (!value) return value
  return value.charAt(0).toUpperCase() + value.slice(1)
}
