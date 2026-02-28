"use client"

import React, { useEffect, useMemo, useRef, useState } from "react"
import * as d3 from "d3"
import type { AirQualityData } from "@/types"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { getMetricColor } from "@/lib/chart-colors"

type MetricKey =
  | "PM25_Concentration"
  | "PM10_Concentration"
  | "NO2_Concentration"
  | "CO_Concentration"
  | "O3_Concentration"
  | "SO2_Concentration"

const METRICS: { key: MetricKey; label: string }[] = [
  { key: "PM25_Concentration", label: "PM2.5" },
  { key: "PM10_Concentration", label: "PM10" },
  { key: "NO2_Concentration", label: "NO2" },
  { key: "CO_Concentration", label: "CO" },
  { key: "O3_Concentration", label: "O3" },
  { key: "SO2_Concentration", label: "SO2" },
]

interface MonthlyRadialMissingProps {
  data: AirQualityData[]
}

interface DayMissingStat {
  date: Date
  ratios: Record<MetricKey, number> // 0..1 por métrica
}

export default function MonthlyRadialMissing({ data }: MonthlyRadialMissingProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const tooltipRef = useRef<HTMLDivElement | null>(null)

  const years = useMemo(() => {
    if (!data || data.length === 0) return [] as number[]
    const min = d3.min(data, (d: AirQualityData) => d.time) as Date
    const max = d3.max(data, (d: AirQualityData) => d.time) as Date
    const from = min.getFullYear()
    const to = max.getFullYear()
    const ys: number[] = []
    for (let y = from; y <= to; y++) ys.push(y)
    return ys
  }, [data])
  const [year, setYear] = useState<number>(() => (years.length ? years[0] : new Date().getFullYear()))
  const [visibleMetrics, setVisibleMetrics] = useState<Record<MetricKey, boolean>>({
    PM25_Concentration: true,
    PM10_Concentration: true,
    NO2_Concentration: true,
    CO_Concentration: true,
    O3_Concentration: true,
    SO2_Concentration: true,
  })

  useEffect(() => {
    if (years.length && !years.includes(year)) setYear(years[0])
  }, [years])

  // Compute per-day missing ratio for selected metric and year
  const dailyStats = useMemo(() => {
    if (!data || data.length === 0) return [] as DayMissingStat[]

    const dayRoll = d3.rollup(
      data,
      (arr: AirQualityData[]) => {
        const counters: Record<MetricKey, { total: number; missing: number }> = {
          PM25_Concentration: { total: 0, missing: 0 },
          PM10_Concentration: { total: 0, missing: 0 },
          NO2_Concentration: { total: 0, missing: 0 },
          CO_Concentration: { total: 0, missing: 0 },
          O3_Concentration: { total: 0, missing: 0 },
          SO2_Concentration: { total: 0, missing: 0 },
        }
        for (const d of arr) {
          (Object.keys(counters) as MetricKey[]).forEach((k) => {
            counters[k].total += 1
            const v = d[k]
            if (isNaN(v) || v === null || v === undefined) counters[k].missing += 1
          })
        }
        const ratios = {} as Record<MetricKey, number>
        ;(Object.keys(counters) as MetricKey[]).forEach((k) => {
          const c = counters[k]
          ratios[k] = c.total > 0 ? c.missing / c.total : 0
        })
        return { ratios }
      },
      (d: AirQualityData) => d3.timeDay(d.time)
    )

    const result: DayMissingStat[] = []
    for (const [date, agg] of dayRoll.entries()) {
      if (date.getFullYear() === year) {
        result.push({ date, ratios: agg.ratios })
      }
    }
    result.sort((a, b) => a.date.getTime() - b.date.getTime())
    return result
  }, [data, year])

  // Group by month
  const byMonth = useMemo(() => {
    const groups: Record<number, DayMissingStat[]> = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [], 8: [], 9: [], 10: [], 11: [] }
    dailyStats.forEach((d) => {
      groups[d.date.getMonth()].push(d)
    })
    return groups
  }, [dailyStats])

  // Render all 12 mini-radials
  useEffect(() => {
    if (!containerRef.current) return

    const parent = d3.select(containerRef.current)
    parent.selectAll("svg.month-radial").remove()
    // Ensure tooltip exists
    if (!tooltipRef.current) {
      const t = document.createElement("div")
      t.className = "radial-tooltip"
      Object.assign(t.style as any, {
        position: "fixed",
        pointerEvents: "none",
        zIndex: 40,
        background: "rgba(0,0,0,0.8)",
        color: "#fff",
        padding: "6px 8px",
        borderRadius: "6px",
        fontSize: "12px",
        lineHeight: "1.2",
        display: "none",
        maxWidth: "260px",
        whiteSpace: "pre-line",
      } as any)
      document.body.appendChild(t)
      tooltipRef.current = t
    }

    const width = 150
    const height = 120
    const margin = { top: 14, right: 10, bottom: 24, left: 10 }
    const innerRadius = 18
    const outerRadius = Math.min(width, height) / 2 - 12 // extra padding to avoid overflow

    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

    for (let m = 0; m < 12; m++) {
      const monthData = byMonth[m]
      const svg = parent
        .append("svg")
        .attr("class", "month-radial")
        .attr("width", width)
        .attr("height", height)

      // Zoomable group
      const zoomG = svg.append("g")
      const g = zoomG
        .append("g")
        .attr("transform", `translate(${width / 2},${height / 2})`)

      // Title
      svg
        .append("text")
        .attr("x", width / 2)
        .attr("y", height - 6)
        .attr("text-anchor", "middle")
        .style("font-size", "12px")
        .style("fill", "#6b7280")
        .text(monthNames[m])

      if (!monthData || monthData.length === 0) {
        // Draw empty ring
        g.append("circle").attr("r", (innerRadius + outerRadius) / 2).attr("fill", "none").attr("stroke", "#e5e7eb")
        continue
      }

      const angle = d3
        .scaleLinear()
        .domain([0, monthData.length])
        .range([0, Math.PI * 2])

      const radius = d3
        .scaleLinear()
        .domain([0, 1])
        .range([innerRadius, outerRadius])

      // Background ring
      g.append("circle").attr("r", innerRadius).attr("fill", "white").attr("stroke", "#cbd5e1").attr("stroke-width", 1)

      // For each metric, draw a radial path
      const metricKeys: MetricKey[] = METRICS.map((m) => m.key)

      metricKeys.forEach((k, idx) => {
        if (!visibleMetrics[k]) return
        const series = monthData.map((d) => ({ date: d.date, value: d.ratios[k] }))

        const line = d3
          .lineRadial<{ date: Date; value: number }>()
          .angle((d: { date: Date; value: number }, i: number) => angle(i))
          .radius((d: { date: Date; value: number }) => radius(d.value))
          .curve(d3.curveCardinalClosed)

        // Soft filled area for background silhouette per metric
        const area = d3
          .areaRadial<{ date: Date; value: number }>()
          .angle((d: { date: Date; value: number }, i: number) => angle(i))
          .innerRadius(innerRadius)
          .outerRadius((d: { date: Date; value: number }) => radius(d.value))
          .curve(d3.curveCardinalClosed)

        const color = getMetricColor(k)

        g
          .append("path")
          .datum(series)
          .attr("d", area as any)
          .attr("fill", color)
          .attr("opacity", 0.18)

        g
          .append("path")
          .datum(series)
          .attr("d", line as any)
          .attr("fill", "none")
          .attr("stroke", color)
          .attr("stroke-width", 1.8)
          .attr("opacity", 0.9)
      })

      // Tooltip interaction per month chart
      const handleMove = (event: any) => {
        if (!tooltipRef.current) return
        const [mx, my] = d3.pointer(event)
        const cx = width / 2
        const cy = height / 2
        const dx = mx - cx
        const dy = my - cy
        let ang = Math.atan2(dy, dx)
        if (ang < 0) ang += Math.PI * 2
        const idx = Math.max(0, Math.min(monthData.length - 1, Math.round((ang / (Math.PI * 2)) * (monthData.length - 1))))
        const d = monthData[idx]
        const dateStr = d.date.toISOString().slice(0, 10)
        const lines: string[] = [dateStr]
        METRICS.forEach(({ key, label }) => {
          if (!visibleMetrics[key]) return
          const v = d.ratios[key]
          const pct = isFinite(v) ? (v * 100).toFixed(1) : "-"
          lines.push(`${label}: ${pct}%`)
        })
        tooltipRef.current.textContent = lines.join("\n")
        tooltipRef.current.style.left = `${event.clientX + 12}px`
        tooltipRef.current.style.top = `${event.clientY + 12}px`
        tooltipRef.current.style.display = "block"
      }
      const handleLeave = () => {
        if (tooltipRef.current) tooltipRef.current.style.display = "none"
      }
      svg.on("mousemove", handleMove as any)
      svg.on("mouseleave", handleLeave as any)

      // Per-chart zoom behavior
      const zoom = d3
        .zoom<SVGSVGElement, unknown>()
        .scaleExtent([1, 5])
        .translateExtent([
          [0, 0],
          [width, height],
        ])
        .on("zoom", (event: any) => {
          const t = event.transform
          // keep center anchored
          const k = Math.max(1, Math.min(5, t.k))
          zoomG.attr("transform", `translate(${(1 - k) * width / 2},${(1 - k) * height / 2}) scale(${k})`)
        })

      svg.call(zoom as any)
    }
  }, [byMonth, visibleMetrics])

  return (
    <Card className="w-full">
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base font-medium"></CardTitle>
        <div className="flex gap-4 items-center">
          <div className="hidden md:flex items-center gap-3">
            {METRICS.map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => setVisibleMetrics((s) => ({ ...s, [m.key]: !s[m.key] }))}
                className="flex items-center gap-1 text-xs select-none"
                title={visibleMetrics[m.key] ? "Ocultar" : "Mostrar"}
                style={{ opacity: visibleMetrics[m.key] ? 1 : 0.35 }}
              >
                <span
                  className="inline-block w-3 h-3 rounded"
                  style={{ background: getMetricColor(m.key) }}
                />
                <span className="underline cursor-pointer">{m.label}</span>
              </button>
            ))}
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
      </CardHeader>
      <CardContent>
        <div ref={containerRef} className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3" />
      </CardContent>
    </Card>
  )
}
