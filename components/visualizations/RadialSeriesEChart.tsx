"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import * as echarts from "echarts"
import { Button } from "@/components/ui/button"
import type { AirQualityData } from "@/types"
import { highlightSync, type HighlightState } from "@/lib/highlight-sync"

interface RadialSeriesEChartProps {
  data: AirQualityData[]
  metrics: string[]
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

const MONTH_NAMES = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
]

const MAX_PERCENT = 100
const POLAR_INNER_RADIUS = 10 // % relativo al contenedor del gráfico
const POLAR_OUTER_RADIUS = 20

const daysInMonth = (month: number) => {
  // 2024 es año bisiesto para cubrir febrero con 29 días
  return new Date(2024, month + 1, 0).getDate()
}

export default function RadialSeriesEChart({ data, metrics }: RadialSeriesEChartProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const chartInstanceRef = useRef<echarts.ECharts | null>(null)
  const [highlight, setHighlight] = useState<HighlightState>({ enabled: false, granularity: "day", range: null })
  const ignorePointerRef = useRef(false)
  const lastEmitTsRef = useRef(0)
  const pointerRafRef = useRef<number | null>(null)
  const EMIT_THROTTLE_MS = 80
  const years = useMemo(() => {
    const yearSet = new Set<number>()
    data.forEach((entry) => {
      const time = entry.time
      if (time instanceof Date && !Number.isNaN(time.getTime())) {
        yearSet.add(time.getUTCFullYear())
      }
    })
    return Array.from(yearSet).sort((a, b) => a - b)
  }, [data])
  const [selectedYear, setSelectedYear] = useState<number | null>(null)

  useEffect(() => {
    if (selectedYear === null && years.length > 0) {
      setSelectedYear(years[years.length - 1])
    } else if (selectedYear !== null && !years.includes(selectedYear)) {
      setSelectedYear(years.length > 0 ? years[years.length - 1] : null)
    }
  }, [selectedYear, years])

  const monthlySeries = useMemo(() => {
    const filteredData = selectedYear === null ? data : data.filter((entry) => {
      const time = entry.time
      return time instanceof Date && time.getUTCFullYear() === selectedYear
    })

    const template = Array.from({ length: 12 }, (_, month) => {
      const dayCount = daysInMonth(month)
      const totals: Record<string, number[]> = {}
      const missing: Record<string, number[]> = {}

      metrics.forEach((metric) => {
        totals[metric] = Array(dayCount).fill(0)
        missing[metric] = Array(dayCount).fill(0)
      })

      return {
        month,
        days: Array.from({ length: dayCount }, (_, i) => i + 1),
        totals,
        missing,
      }
    })

    filteredData.forEach((entry) => {
      const time = entry.time
      if (!(time instanceof Date)) return

      const month = time.getUTCMonth()
      const dayIndex = time.getUTCDate() - 1
      const monthBucket = template[month]

      metrics.forEach((metric) => {
        const totalArray = monthBucket.totals[metric]
        const missingArray = monthBucket.missing[metric]

        if (totalArray && missingArray && dayIndex >= 0 && dayIndex < totalArray.length) {
          totalArray[dayIndex] += 1
          const value = entry[metric as keyof AirQualityData] as number | null | undefined
          if (value == null || Number.isNaN(value)) {
            missingArray[dayIndex] += 1
          }
        }
      })
    })

    return template.map((monthBucket) => {
      const series = Object.fromEntries(
        metrics.map((metric) => {
          const totals = monthBucket.totals[metric]
          const missing = monthBucket.missing[metric]
          const percents = totals.map((total, idx) => {
            if (total === 0) return MAX_PERCENT
            const percent = (missing[idx] / total) * 100
            return Number(percent.toFixed(2))
          })
          return [metric, percents]
        }),
      ) as Record<string, number[]>

      return {
        month: monthBucket.month,
        days: monthBucket.days,
        series,
      }
    })
  }, [data, metrics, selectedYear])

  const hasDataForYear = useMemo(() => {
    if (selectedYear === null) return data.length > 0
    return data.some((entry) => entry.time instanceof Date && entry.time.getUTCFullYear() === selectedYear)
  }, [data, selectedYear])

  useEffect(() => {
    const unsub = highlightSync.subscribe(setHighlight)
    return () => unsub()
  }, [])

  useEffect(() => {
    if (!containerRef.current) return

    if (!chartInstanceRef.current) {
      chartInstanceRef.current = echarts.init(containerRef.current)
    }

    const rows = 3
    const cols = 4
    const radius = 18

    const polars = monthlySeries.map((_, index) => {
      const row = Math.floor(index / cols)
      const col = index % cols
      const centerX = ((col * 2 + 1) / (cols * 2)) * 100
      const centerY = ((row * 2 + 1) / (rows * 2)) * 100

      return {
        id: `polar-${index}`,
        center: [`${centerX}%`, `${centerY}%`],
        radius: [`${Math.max(POLAR_INNER_RADIUS - 5, 5)}%`, `${POLAR_OUTER_RADIUS}%`],
      }
    })

    const angleAxes = monthlySeries.map((monthData, index) => ({
      polarId: `polar-${index}`,
      type: "category" as const,
      boundaryGap: false,
      data: monthData.days.map((day) => day.toString()),
      axisLabel: {
        fontSize: 9,
        formatter: (value: string) => value,
      },
      axisLine: { lineStyle: { opacity: 0.3 } },
      splitLine: { show: false },
    }))

    const radiusAxes = monthlySeries.map((_, index) => ({
      polarId: `polar-${index}`,
      type: "value" as const,
      min: 0,
      max: MAX_PERCENT,
      axisLabel: {
        formatter: (value: number) => `${value}%`,
        fontSize: 9,
      },
      axisLine: { lineStyle: { opacity: 0.3 } },
      splitLine: { lineStyle: { opacity: 0.2 } },
    }))

    const titles = monthlySeries.map((monthData, index) => {
      const center = polars[index].center
      const y = parseFloat(center[1])
      const top = Math.max(23 + y - POLAR_OUTER_RADIUS / 2, 2)

      return {
        text: MONTH_NAMES[monthData.month],
        left: center[0],
        top: `${top}%`,
        textAlign: "center" as const,
        textVerticalAlign: "middle" as const,
        textStyle: {
          fontSize: 12,
          fontWeight: 600,
          color: "#64748b",
        },
      }
    })

    const series = monthlySeries.flatMap((monthData, monthIndex) => {
      return metrics.map((metric) => ({
        id: `series-${monthIndex}-${metric}`,
        name: METRIC_LABELS[metric] || metric,
        type: "line" as const,
        coordinateSystem: "polar" as const,
        polarId: `polar-${monthIndex}`,
        data: monthData.series[metric] ?? [],
        roundCap: true,
        showSymbol: false,
        lineStyle: {
          width: 1.5,
          color: METRIC_COLORS[metric] || undefined,
          opacity: 0.9,
        },
        areaStyle: {
          color: METRIC_COLORS[metric] || undefined,
          opacity: 0.12,
        },
      }))
    })

    const angleAxisIndexes = monthlySeries.map((_, index) => index)

    const option: echarts.EChartsOption = {
      animation: false,
      legend: {
        top: "1%",
        type: "scroll",
        data: metrics.map((metric) => METRIC_LABELS[metric] || metric),
      },
      tooltip: {
        trigger: "axis",
        axisPointer: {
          type: "cross",
          link: [{ xAxisIndex: "all" }],
        },
        formatter: (raw: any) => {
          const paramsArray = Array.isArray(raw) ? raw : [raw]
          if (paramsArray.length === 0) return ""

          const first = paramsArray[0]
          const day = first.axisValue ?? first.name ?? ""
          const monthIdx = first.seriesId ? Number(first.seriesId.split("-")[1]) : 0
          const monthName = MONTH_NAMES[monthlySeries[monthIdx]?.month ?? 0]

          const lines = paramsArray
            .map((p: any) => {
              const rawValue = typeof p.value === "number" ? p.value : p.value
              const valueText = typeof rawValue === "number" ? `${rawValue.toFixed(1)}% faltante` : rawValue
              return `${p.marker}${p.seriesName}: ${valueText}`
            })
            .join("<br/>")

          return `${monthName} ${day}<br/>${lines}`
        },
      },
      polar: polars,
      angleAxis: angleAxes,
      radiusAxis: radiusAxes,
      title: titles,
      series,
      dataZoom: [
        {
          type: "inside",
          angleAxisIndex: angleAxisIndexes,
        },
        {
          type: "slider",
          angleAxisIndex: angleAxisIndexes,
          start: 0,
          end: 100,
          height: 10,
          bottom: 0,
        },
      ],
    }

    chartInstanceRef.current.setOption(option)

    const resizeObserver = new ResizeObserver(() => {
      chartInstanceRef.current?.resize()
    })

    resizeObserver.observe(containerRef.current)

    // Emit global highlight on hover (throttled, day-level)
    const handlePointer = (evt: any) => {
      if (ignorePointerRef.current) return
      const p = Array.isArray(evt?.data) ? evt.data[0] : evt
      const seriesId: string | undefined = evt?.seriesId
      const dataIndex: number | undefined = evt?.dataIndex
      if (!seriesId || dataIndex == null) return
      const parts = seriesId.split("-")
      if (parts.length < 3) return
      const monthIdx = Number(parts[1])
      if (Number.isNaN(monthIdx) || monthIdx < 0 || monthIdx >= monthlySeries.length) return
      const targetMonth = monthlySeries[monthIdx]
      const dayIdx = dataIndex
      if (dayIdx < 0 || dayIdx >= targetMonth.days.length) return
      const baseYear =
        selectedYear ??
        (years.length ? years[years.length - 1] : new Date().getUTCFullYear())
      const start = new Date(Date.UTC(baseYear, targetMonth.month, dayIdx + 1, 0, 0, 0))
      const end = new Date(start.getTime() + 24 * 3600 * 1000 - 1)
      const now = performance.now()
      if (now - lastEmitTsRef.current < EMIT_THROTTLE_MS) return
      lastEmitTsRef.current = now
      if (pointerRafRef.current) cancelAnimationFrame(pointerRafRef.current)
      pointerRafRef.current = requestAnimationFrame(() => {
        highlightSync.setRange(start, end)
      })
    }

    chartInstanceRef.current.on("mouseover", handlePointer)

    return () => {
      resizeObserver.disconnect()
      chartInstanceRef.current?.off("mouseover", handlePointer)
      if (pointerRafRef.current) cancelAnimationFrame(pointerRafRef.current)
      chartInstanceRef.current?.dispose()
      chartInstanceRef.current = null
    }
  }, [metrics, monthlySeries])

  // React to global highlight: show tooltip on matching month/day
  useEffect(() => {
    const chart = chartInstanceRef.current
    if (!chart) return
    if (!highlight.enabled || !highlight.range) {
      chart.dispatchAction({ type: "hideTip" })
      return
    }
    const start = highlight.range.start
    if (!(start instanceof Date) || Number.isNaN(start.getTime())) return
    const monthIdx = start.getUTCMonth()
    const dayIdx = start.getUTCDate() - 1
    if (monthIdx < 0 || monthIdx >= monthlySeries.length) return
    const targetMonth = monthlySeries[monthIdx]
    if (!targetMonth || dayIdx < 0 || dayIdx >= targetMonth.days.length) return

    const metricIdx = 0 // focus on first metric for tooltip alignment
    const seriesIndex = monthIdx * metrics.length + metricIdx
    ignorePointerRef.current = true
    chart.dispatchAction({
      type: "showTip",
      seriesIndex,
      dataIndex: dayIdx,
    })
    requestAnimationFrame(() => {
      ignorePointerRef.current = false
    })
  }, [highlight, monthlySeries, metrics.length])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-muted-foreground">Año:</span>
        {years.length > 0 ? (
          years.map((year) => (
            <Button
              key={year}
              size="sm"
              variant={selectedYear === year ? "default" : "outline"}
              onClick={() => setSelectedYear(year)}
            >
              {year}
            </Button>
          ))
        ) : (
          <span className="text-sm text-muted-foreground">Sin datos</span>
        )}
        {selectedYear !== null && !hasDataForYear && (
          <span className="text-xs text-muted-foreground">Sin registros para {selectedYear}</span>
        )}
      </div>

      <div ref={containerRef} style={{ width: "100%", minHeight: 720 }} />
    </div>
  )
}
