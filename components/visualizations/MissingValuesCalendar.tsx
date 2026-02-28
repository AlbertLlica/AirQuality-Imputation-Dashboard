"use client"

import React, { useEffect, useMemo, useRef, useState } from "react"
import * as echarts from "echarts"
import { getMetricColor } from "@/lib/chart-colors"
import { highlightSync, type HighlightState } from "@/lib/highlight-sync"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { AirQualityData } from "@/types"

type MetricKey =
  | "AQI"
  | "PM25_Concentration"
  | "PM10_Concentration"
  | "NO2_Concentration"
  | "CO_Concentration"
  | "O3_Concentration"
  | "SO2_Concentration"

const METRICS: { key: MetricKey; label: string; unit: string }[] = [
  { key: "AQI", label: "AQI", unit: "índice" },
  { key: "PM25_Concentration", label: "PM2.5", unit: "μg/m³" },
  { key: "PM10_Concentration", label: "PM10", unit: "μg/m³" },
  { key: "NO2_Concentration", label: "NO2", unit: "μg/m³" },
  { key: "CO_Concentration", label: "CO", unit: "mg/m³" },
  { key: "O3_Concentration", label: "O3", unit: "μg/m³" },
  { key: "SO2_Concentration", label: "SO2", unit: "μg/m³" },
]

interface MissingValuesCalendarProps {
  data: AirQualityData[]
  defaultMetric?: MetricKey
}

interface DayMissingStat {
  date: Date
  dateKey: string
  total: number
  missing: number
  ratio: number // 0..1
}

function CalendarInstance({ data, defaultMetric = "AQI" }: MissingValuesCalendarProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<HTMLDivElement>(null)
  const chartInstanceRef = useRef<echarts.ECharts | null>(null)
  const [highlight, setHighlight] = useState<HighlightState>({ enabled: false, granularity: "day", range: null })
  const [metric, setMetric] = useState<MetricKey>(defaultMetric)
  const years = useMemo(() => {
    if (!data || data.length === 0) return [] as number[]
    const times = data
      .map((d) => d.time)
      .filter((t): t is Date => t instanceof Date && !Number.isNaN(t.getTime()))
    if (!times.length) return []
    const min = times.reduce((acc, curr) => (curr.getTime() < acc.getTime() ? curr : acc))
    const max = times.reduce((acc, curr) => (curr.getTime() > acc.getTime() ? curr : acc))
    const from = min.getFullYear()
    const to = max.getFullYear()
    const ys: number[] = []
    for (let y = from; y <= to; y++) ys.push(y)
    return ys
  }, [data])
  const [year, setYear] = useState<number>(() => (years.length ? years[0] : new Date().getFullYear()))

  useEffect(() => {
    if (years.length && !years.includes(year)) {
      setYear(years[0])
    }
  }, [years])

  useEffect(() => {
    const unsub = highlightSync.subscribe(setHighlight)
    return () => unsub()
  }, [])

  const floorDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const startOfWeek = (date: Date) => {
    const start = floorDay(date)
    const day = start.getDay()
    start.setDate(start.getDate() - day)
    return start
  }
  const startOfMonth = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1)
  const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)

  const dailyStats = useMemo<DayMissingStat[]>(() => {
    if (!data || data.length === 0) return []

    const byKey = new Map<string, DayMissingStat>()

    data.forEach((entry) => {
      const time = entry.time
      if (!(time instanceof Date) || Number.isNaN(time.getTime())) return
      const year = time.getFullYear()
      const month = time.getMonth()
      const day = time.getDate()
      const key = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`
      if (!byKey.has(key)) {
        byKey.set(key, {
          date: new Date(year, month, day),
          dateKey: key,
          total: 0,
          missing: 0,
          ratio: 0,
        })
      }
      const aggregate = byKey.get(key)!
      aggregate.total += 1
      let isMissing = false
      if (metric === "AQI") {
        isMissing = [
          entry.PM25_Concentration,
          entry.PM10_Concentration,
          entry.NO2_Concentration,
          entry.CO_Concentration,
          entry.O3_Concentration,
          entry.SO2_Concentration,
        ].some((v) => v === null || v === undefined || Number.isNaN(v))
      } else {
        const value = entry[metric]
        isMissing = value === null || value === undefined || Number.isNaN(value)
      }
      if (isMissing) {
        aggregate.missing += 1
      }
      aggregate.ratio = aggregate.total > 0 ? aggregate.missing / aggregate.total : 0
    })

    return Array.from(byKey.values()).sort((a, b) => a.date.getTime() - b.date.getTime())
  }, [data, metric])

  const calendarData = useMemo(() => {
    return dailyStats.map((stat) => {
      const ratioPercent = Number((stat.ratio * 100).toFixed(2))
      return {
        value: [stat.dateKey, ratioPercent],
        date: stat.date,
        missing: stat.missing,
        total: stat.total,
      }
    })
  }, [dailyStats])

  const decoratedData = useMemo(() => {
    const range = highlight.enabled && highlight.range ? highlight.range : null
    return calendarData.map((point) => {
      const date = point.date as Date
      const inRange = !range || (date >= range.start && date <= range.end)
      return {
        ...point,
        itemStyle: inRange ? undefined : { opacity: 0.25 },
      }
    })
  }, [calendarData, highlight])

  useEffect(() => {
    if (!chartRef.current) return

    if (!chartInstanceRef.current) {
      chartInstanceRef.current = echarts.init(chartRef.current)
    }

    const baseColor = getMetricColor(metric)
    const option: echarts.EChartsOption = {
      title: {
        show: false,
      },
      tooltip: {
        trigger: "item",
        confine: true,
        appendToBody: true,
        backgroundColor: "#ffffff",
        borderColor: "rgba(148,163,184,0.35)",
        textStyle: {
          fontSize: 12,
          color: "#0f172a",
        },
        formatter: (params: any) => {
          if (!params || !params.data) return ""
          const { value, missing = 0, total = 0 } = params.data
          const dateLabel = echarts.time.format(value[0], "{yyyy}-{MM}-{dd}", false)
          const percent = typeof value[1] === "number" ? value[1].toFixed(1) : value[1]
          return `
            <div style="font-weight:600;margin-bottom:4px;">${dateLabel}</div>
            <div style="display:flex;justify-content:space-between;gap:12px;">
              <span style="color:#334155;">Datos faltantes</span>
              <span style="font-weight:600;color:#0f172a;">${missing}/${total}</span>
            </div>
            <div style="display:flex;justify-content:space-between;gap:12px;">
              <span style="color:#334155;">Porcentaje</span>
              <span style="font-weight:600;color:#0f172a;">${percent}%</span>
            </div>
          `
        },
      },
      visualMap: {
        min: 0,
        max: 100,
        type: "continuous",
        orient: "vertical",
        left: "right",
        top: 50,
        text: ["+", "-"],
        textStyle: {
          color: "#475569",
          fontSize: 11,
        },
        inRange: {
          color: ["#e2e8f0", baseColor],
        },
        controller: {
          inRange: {
            color: ["#cbd5f5", baseColor],
          },
        },
      },
      calendar: {
        top: 50,
        left: 56,
        right: 56,
        //bottom: 10,
        height: 200,
        range: String(year),
        cellSize: ["auto", 18],
        splitLine: {
          show: true,
          lineStyle: {
            color: "#cbd5f5",
            width: 1,
          },
        },
        itemStyle: {
          borderWidth: 0.6,
          borderColor: "rgba(148,163,184,0.6)",
          color: "#f8fafc",
        },
        dayLabel: {
          firstDay: 1,
          color: "#64748b",
          fontSize: 10,
        },
        monthLabel: {
          color: "#334155",
          fontSize: 12,
          margin: 16,
        },
        yearLabel: {
          show: false,
        },
      },
      series: [
        {
          type: "heatmap",
          coordinateSystem: "calendar",
          data: decoratedData,
          emphasis: {
            itemStyle: {
              borderColor: "#0ea5e9",
              borderWidth: 1.5,
              shadowBlur: 8,
              shadowColor: "rgba(14,165,233,0.35)",
            },
          },
        },
      ],
    }

    chartInstanceRef.current.setOption(option)

    const chart = chartInstanceRef.current

    chart.off("mouseover")
    chart.off("mouseout")

    chart.on("mouseover", (params) => {
      if (!params || params.componentType !== "series") return
      if (!highlight.enabled) {
        return
      }
      const rawValue = params.value as unknown
      let valueStr: string | undefined
      if (Array.isArray(rawValue) && rawValue.length > 0 && typeof rawValue[0] === "string") {
        valueStr = rawValue[0]
      } else if (typeof rawValue === "string") {
        valueStr = rawValue
      }
      if (!valueStr) return

      const hoveredDate = new Date(valueStr)
      if (Number.isNaN(hoveredDate.getTime())) return

      let start = floorDay(hoveredDate)
      let endExclusive = addDays(start, 1)
      if (highlight.granularity === "week") {
        start = startOfWeek(hoveredDate)
        endExclusive = addDays(start, 7)
      } else if (highlight.granularity === "month") {
        start = startOfMonth(hoveredDate)
        endExclusive = new Date(start.getFullYear(), start.getMonth() + 1, 1)
      }

      highlightSync.setRange(start, new Date(endExclusive.getTime() - 1))
    })

    chart.on("mouseout", () => {
      if (highlight.enabled) {
        highlightSync.clear()
      }
    })

    // React to global highlight: find matching day and show tooltip
    if (highlight.enabled && highlight.range) {
      const idx = decoratedData.findIndex(
        (d) =>
          highlight.range &&
          highlight.range.start <= d.date &&
          highlight.range.end >= d.date
      )
      if (idx >= 0) {
        chart.dispatchAction({
          type: "showTip",
          seriesIndex: 0,
          dataIndex: idx,
        })
      }
    }

    const resizeObserver = new ResizeObserver(() => {
      chartInstanceRef.current?.resize()
    })

    if (containerRef.current) {
      resizeObserver.observe(containerRef.current)
    }

    return () => {
      resizeObserver.disconnect()
      chartInstanceRef.current?.dispose()
      chartInstanceRef.current = null
    }
  }, [decoratedData, highlight, metric, year])

  const metricInfo = METRICS.find((m) => m.key === metric)

  return (
    <Card className="w-full" ref={containerRef}>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base font-medium">
          Mapa de calor de valores faltantes por día
        </CardTitle>
        <div className="flex items-center gap-3">
          <Badge variant="secondary">{metricInfo?.label}</Badge>
        </div>
      </CardHeader>
      <CardContent className="pt-0">
        <div className="flex flex-wrap items-center gap-5 mb-1">
          <div className="min-w-[220px]">
            <Select value={metric} onValueChange={(v) => setMetric(v as MetricKey)}>
              <SelectTrigger className="w-[220px]">
                <SelectValue placeholder="Métrica" />
              </SelectTrigger>
              <SelectContent>
                {METRICS.map((m) => (
                  <SelectItem key={m.key} value={m.key}>{m.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-[140px]">
            <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
              <SelectTrigger className="w-[140px]">
                <SelectValue placeholder="Año" />
              </SelectTrigger>
              <SelectContent>
                {years.map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {data.length === 0 ? (
          <div className="text-sm text-muted-foreground">No hay datos disponibles</div>
        ) : (
          <div ref={chartRef} className="w-full" style={{ minHeight: 250 }} />
        )}
      </CardContent>
    </Card>
  )
}

export default function MissingValuesCalendar({ data, defaultMetric = "AQI" }: MissingValuesCalendarProps) {
  const [instances, setInstances] = useState<Array<{ id: number; metric: MetricKey }>>([
    { id: 1, metric: defaultMetric as MetricKey },
  ])
  const addInstance = () => {
    setInstances((prev) => {
      const nextId = prev.length ? Math.max(...prev.map((i) => i.id)) + 1 : 1
      return [...prev, { id: nextId, metric: defaultMetric as MetricKey }]
    })
  }

  return (
    <div className="w-full space-y-2">
      <div className="flex justify-end">
        <button
          onClick={addInstance}
          className="px-3 py-2 text-sm rounded-md border border-border bg-card hover:bg-accent"
        >
          + Heatmap
        </button>
      </div>
      <div className="grid grid-cols-1 gap-1">
        {instances.map((inst) => (
          <CalendarInstance key={inst.id} data={data} defaultMetric={inst.metric} />
        ))}
      </div>
    </div>
  )
}
