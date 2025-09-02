"use client"

import { useEffect, useRef, useState } from "react"
import * as d3 from "d3"
import type { AnalysisFilters } from "@/components/AdvancedAnalysisFilters"
import type { AirQualityData } from "@/types"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useChartColors } from "@/lib/chart-colors"

interface SparkboxChartProps {
  data: AirQualityData[]
  metric: string
  timeRange: string
  onTimeRangeSelect: (start: Date, end: Date) => void
  advancedFilters: AnalysisFilters
}

interface ProcessedSlice {
  id: number
  date: Date
  values: { timestamp: Date; value: number }[]
  duration: number
  xPos: number
  minValue: number
  maxValue: number
  avgValue: number
  medianValue: number
  lowerQuartileValue: number
  upperQuartileValue: number
  xScaleCustom?: d3.ScaleTime<number, number>
}

interface TooltipData {
  slice: ProcessedSlice
  coordinates: [number, number]
  referenceLine: {
    value: number
    title: string
  }
}

const METRICS = [
  { value: "PM25_Concentration", label: "PM2.5", unit: "μg/m³", color: "#e53e3e" },
  { value: "PM10_Concentration", label: "PM10", unit: "μg/m³", color: "#dd6b20" },
  { value: "NO2_Concentration", label: "NO2", unit: "μg/m³", color: "#3182ce" },
  { value: "CO_Concentration", label: "CO", unit: "mg/m³", color: "#38a169" },
  { value: "O3_Concentration", label: "O3", unit: "μg/m³", color: "#805ad5" },
  { value: "SO2_Concentration", label: "SO2", unit: "μg/m³", color: "#d69e2e" },
]

export default function SparkboxChart({
  data,
  metric,
  timeRange,
  onTimeRangeSelect,
  advancedFilters,
}: SparkboxChartProps) {
  const svgRef = useRef<SVGSVGElement>(null)
  const timelineSvgRef = useRef<SVGSVGElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [processedData, setProcessedData] = useState<ProcessedSlice[]>([])
  const [activeIndex, setActiveIndex] = useState<number | null>(null)
  const [tooltipData, setTooltipData] = useState<TooltipData | null>(null)
  const [zoomTransform, setZoomTransform] = useState<d3.ZoomTransform | null>(null)
  const [currentMetric, setCurrentMetric] = useState(metric)
  const chartColors = useChartColors()

  // Settings - simplified to essential only
  const [selectedLayers] = useState({
    "min-max": true,
    quartiles: true,
    median: true,
    average: false,
    "raw data": true,
  })
  const [colourScheme] = useState<"lines" | "boxes">("boxes")
  const [normalizeSliceWidths] = useState(false)
  const [showGridLines] = useState(true)
  const [showTimeline] = useState(true)

  // Dimensions
  const margin = { top: 20, right: 15, bottom: 30, left: 60 }
  const timelineMargin = { top: 10, right: 15, bottom: 30, left: 60 }
  const containerWidth = 1000
  const containerHeight = 400
  const timelineHeight = 60
  const width = containerWidth - margin.left - margin.right
  const height = containerHeight - margin.top - margin.bottom

  const currentMetricInfo = METRICS.find((m) => m.value === currentMetric) || METRICS[0]

  // Process data into time slices
  useEffect(() => {
    if (!data.length) return

    const validData = data.filter((d) => {
      const value = d[currentMetric as keyof AirQualityData] as number
      return !isNaN(value) && value !== null && value !== undefined
    })
    if (validData.length === 0) return

    // Sort by time
    validData.sort((a, b) => a.time.getTime() - b.time.getTime())

    // Group data by month for better visualization
    const monthlyGroups = d3.group(validData, (d) => d3.timeMonth(d.time))
    const slices: ProcessedSlice[] = []
    let cumulativePos = 0
    let sliceId = 0

    monthlyGroups.forEach((monthData, monthStart) => {
      const values = monthData.map((d) => ({
        timestamp: d.time,
        value: d[currentMetric as keyof AirQualityData] as number,
      }))

      const sortedValues = values.map((v) => v.value).sort(d3.ascending)
      const duration = (monthData[monthData.length - 1].time.getTime() - monthData[0].time.getTime()) / 1000

      const slice: ProcessedSlice = {
        id: sliceId++,
        date: monthStart,
        values,
        duration,
        xPos: cumulativePos,
        minValue: d3.min(sortedValues) || 0,
        maxValue: d3.max(sortedValues) || 0,
        avgValue: d3.mean(sortedValues) || 0,
        medianValue: d3.median(sortedValues) || 0,
        lowerQuartileValue: d3.quantile(sortedValues, 0.25) || 0,
        upperQuartileValue: d3.quantile(sortedValues, 0.75) || 0,
      }

      slices.push(slice)
      cumulativePos += duration
    })

    setProcessedData(slices)
  }, [data, currentMetric])

  // Main chart rendering
  useEffect(() => {
    if (!processedData.length || !svgRef.current) return

    const svg = d3.select(svgRef.current)
    svg.selectAll("*").remove()

    // Scales
    const xPosKey = normalizeSliceWidths ? "id" : "xPos"
    const xExtent = d3.extent(processedData, (d) => d[xPosKey as keyof ProcessedSlice] as number) as [number, number]

    if (!normalizeSliceWidths && processedData.length > 0) {
      xExtent[1] += processedData[processedData.length - 1].duration
    } else {
      xExtent[1] += 1
    }

    const xScale = d3.scaleLinear().domain(xExtent).range([0, width])

    const yScale = d3
      .scaleLinear()
      .domain([0, d3.max(processedData, (d) => d.maxValue) || 0])
      .range([height, 0])

    // Zoom state management
    let currentTransform = d3.zoomIdentity
    let zoomXScale = xScale

    // Setup zoom behavior
    const zoom = d3
      .zoom<SVGSVGElement, unknown>()
      .extent([
        [0, 0],
        [width, height],
      ])
      .scaleExtent([1, Math.max(1, processedData.length / 2)])
      .translateExtent([
        [-width * 0.5, Number.NEGATIVE_INFINITY],
        [width * 1.5, Number.POSITIVE_INFINITY],
      ])
      .on("zoom", (event) => {
        // Prevent zoom during mouse interactions
        if (event.sourceEvent && event.sourceEvent.type === "mousemove") {
          return
        }
        currentTransform = event.transform
        zoomXScale = currentTransform.rescaleX(xScale)
        setZoomTransform(currentTransform)

        // Debounced render to prevent excessive updates
        clearTimeout(renderTimeout)
        renderTimeout = setTimeout(renderChart, 16) // ~60fps
      })

    let renderTimeout: NodeJS.Timeout

    // Setup main SVG structure
    const setupSVG = () => {
      // Clip path
      svg
        .append("defs")
        .append("clipPath")
        .attr("id", "sparkbox-clip")
        .append("rect")
        .attr("width", width)
        .attr("height", height)

      // Main group
      const mainG = svg
        .append("g")
        .attr("class", "main-group")
        .attr("transform", `translate(${margin.left},${margin.top})`)

      // Chart content with clipping
      mainG.append("g").attr("class", "chart-content").attr("clip-path", "url(#sparkbox-clip)")

      // Axes groups
      mainG.append("g").attr("class", "y-axis")
      mainG.append("g").attr("class", "x-axis").attr("transform", `translate(0,${height})`)

      // Interaction overlay (separate from zoom)
      mainG
        .append("rect")
        .attr("class", "interaction-overlay")
        .attr("width", width)
        .attr("height", height)
        .attr("fill", "transparent")
        .style("pointer-events", "all")
        .on("mousemove", handleMouseMove)
        .on("mouseleave", handleMouseLeave)
    }

    // Mouse event handlers
    const handleMouseMove = (event: MouseEvent) => {
      if (currentTransform.k > 1.1) return // Disable mouse interactions during zoom

      const [mouseX] = d3.pointer(event)
      const dataX = zoomXScale.invert(mouseX)

      // Find closest slice
      let closestIndex = -1
      let minDistance = Number.POSITIVE_INFINITY

      processedData.forEach((slice, index) => {
        const slicePos = slice[xPosKey as keyof ProcessedSlice] as number
        const distance = Math.abs(dataX - slicePos)
        if (distance < minDistance) {
          minDistance = distance
          closestIndex = index
        }
      })

      if (closestIndex !== -1 && closestIndex !== activeIndex) {
        setActiveIndex(closestIndex)
        const slice = processedData[closestIndex]
        const activeAggregation = selectedLayers.average ? "avgValue" : "medianValue"
        const aggregationTitle = selectedLayers.average ? "average" : "median"

        setTooltipData({
          slice,
          coordinates: [event.clientX, event.clientY],
          referenceLine: {
            value: slice[activeAggregation as keyof ProcessedSlice] as number,
            title: aggregationTitle,
          },
        })
      }
    }

    const handleMouseLeave = () => {
      setActiveIndex(null)
      setTooltipData(null)
    }

    // Setup custom x-scales for each slice
    processedData.forEach((slice) => {
      slice.xScaleCustom = d3.scaleTime().domain(d3.extent(slice.values, (d) => d.timestamp) as [Date, Date])
    })

    const renderChart = () => {
      const chartContent = svg.select(".chart-content")
      chartContent.selectAll("*").remove()

      const zoomFactor = currentTransform.k

      // Render slices
      processedData.forEach((slice, index) => {
        const sliceX = zoomXScale(slice[xPosKey as keyof ProcessedSlice] as number)
        const sliceWidth = normalizeSliceWidths ? zoomFactor * xScale(1) : zoomFactor * xScale(slice.duration)

        // Culling: skip slices outside visible area
        if (sliceX + sliceWidth < 0 || sliceX > width) return

        const sliceG = chartContent
          .append("g")
          .attr("transform", `translate(${sliceX},0)`)
          .attr("class", index === activeIndex ? "selected" : "")

        if (slice.values.length === 0) {
          // Missing data indicator
          const crossG = sliceG
            .append("g")
            .attr("class", "missing-data-cross")
            .attr("transform", `translate(${sliceWidth / 2},${height / 2})`)

          crossG
            .append("line")
            .attr("x1", -4)
            .attr("x2", 4)
            .attr("y1", -4)
            .attr("y2", 4)
            .attr("stroke", "#999")
            .attr("stroke-width", 1.5)

          crossG
            .append("line")
            .attr("x1", -4)
            .attr("x2", 4)
            .attr("y1", 4)
            .attr("y2", -4)
            .attr("stroke", "#999")
            .attr("stroke-width", 1.5)

          return
        }

        // Setup custom scale for this slice
        if (normalizeSliceWidths) {
          slice.xScaleCustom!.range([0, zoomFactor * xScale(1)])
        } else {
          slice.xScaleCustom!.range([0, zoomFactor * xScale(slice.duration)])
        }

        // Min-max range
        if (selectedLayers["min-max"]) {
          sliceG
            .append("rect")
            .attr("class", `ts-min-max colour-scheme-${colourScheme}`)
            .attr("width", sliceWidth)
            .attr("height", Math.max(0, yScale(slice.minValue) - yScale(slice.maxValue)))
            .attr("y", yScale(slice.maxValue))
            .attr("fill", colourScheme === "lines" ? "none" : `${currentMetricInfo.color}20`)
            .attr("stroke", colourScheme === "lines" ? currentMetricInfo.color : "none")
            .attr("stroke-width", colourScheme === "lines" ? 1 : 0)
        }

        // Quartiles
        if (selectedLayers.quartiles) {
          sliceG
            .append("rect")
            .attr("class", `ts-iqr colour-scheme-${colourScheme}`)
            .attr("width", sliceWidth)
            .attr("height", Math.max(0, yScale(slice.lowerQuartileValue) - yScale(slice.upperQuartileValue)))
            .attr("y", yScale(slice.upperQuartileValue))
            .attr("fill", colourScheme === "lines" ? "none" : `${currentMetricInfo.color}40`)
            .attr("stroke", colourScheme === "lines" ? currentMetricInfo.color : "none")
            .attr("stroke-width", colourScheme === "lines" ? 1.5 : 0)
        }

        // Median line
        if (selectedLayers.median) {
          sliceG
            .append("line")
            .attr("class", `ts-median-2 colour-scheme-${colourScheme}`)
            .attr("x2", sliceWidth)
            .attr("y1", yScale(slice.medianValue))
            .attr("y2", yScale(slice.medianValue))
            .attr("stroke", currentMetricInfo.color)
            .attr("stroke-width", 2)
        }

        // Average line
        if (selectedLayers.average) {
          sliceG
            .append("line")
            .attr("class", `ts-median colour-scheme-${colourScheme}`)
            .attr("x2", sliceWidth)
            .attr("y1", yScale(slice.avgValue))
            .attr("y2", yScale(slice.avgValue))
            .attr("stroke", "#f57c00")
            .attr("stroke-width", 2)
        }

        // Raw data line
        if (selectedLayers["raw data"] && slice.values.length > 1) {
          const lineGenerator = d3
            .line<{ timestamp: Date; value: number }>()
            .x((d) => slice.xScaleCustom!(d.timestamp))
            .y((d) => yScale(d.value))
            .defined((d) => !isNaN(d.value) && isFinite(d.value))

          const pathData = lineGenerator(slice.values)
          if (pathData) {
            sliceG
              .append("path")
              .attr("class", `ts-avg colour-scheme-${colourScheme}`)
              .attr("d", pathData)
              .attr("fill", "none")
              .attr("stroke", "#000000")
              .attr("stroke-width", 1)
          }
        }

        // Grid lines
        if (showGridLines && index < processedData.length - 1) {
          sliceG
            .append("line")
            .attr("class", "gridline")
            .attr("x1", sliceWidth)
            .attr("x2", sliceWidth)
            .attr("y1", 0)
            .attr("y2", height)
            .attr("stroke", "#e0e0e0")
            .attr("stroke-width", 0.5)
        }
      })

      // Update axes
      const yAxis = d3
        .axisLeft(yScale)
        .tickFormat((d) => d3.format(".1s")(d as number))
        .ticks(6)

      svg.select(".y-axis").transition().duration(100).call(yAxis)

      // Custom x-axis with month labels
      const xAxisG = svg.select(".x-axis")
      xAxisG.selectAll("*").remove()

      xAxisG.append("line").attr("x1", 0).attr("x2", width).attr("stroke", "#000").attr("stroke-width", 1)

      processedData.forEach((slice, index) => {
        const sliceX = zoomXScale(slice[xPosKey as keyof ProcessedSlice] as number)
        const sliceWidth = normalizeSliceWidths ? zoomFactor * xScale(1) : zoomFactor * xScale(slice.duration)

        if (sliceX + sliceWidth < 0 || sliceX > width) return

        const labelX = sliceX + sliceWidth / 2
        if (labelX > 0 && labelX < width) {
          let labelText = ""
          if (sliceWidth < 20) {
            labelText = d3.timeFormat("%b")(slice.date).substring(0, 1)
          } else if (sliceWidth < 40) {
            labelText = d3.timeFormat("%b")(slice.date).substring(0, 3)
          } else if (sliceWidth < 80) {
            labelText = d3.timeFormat("%b")(slice.date)
          } else {
            labelText = d3.timeFormat("%b %Y")(slice.date)
          }

          xAxisG
            .append("text")
            .attr("x", labelX)
            .attr("y", 18)
            .attr("text-anchor", "middle")
            .style("font-size", Math.min(12, Math.max(8, sliceWidth / 6)) + "px")
            .style("fill", "#374151")
            .text(labelText)
        }
      })
    }

    // Initialize
    setupSVG()
    renderChart()

    // Apply zoom behavior to main group only
    svg.select(".main-group").call(zoom)

    // Labels
    svg
      .append("text")
      .attr("class", "axis-label")
      .attr("text-anchor", "end")
      .attr("transform", `translate(15, ${margin.top + height / 2}), rotate(-90)`)
      .style("font-size", "12px")
      .style("fill", "#374151")
      .text(`${currentMetricInfo.label} (${currentMetricInfo.unit})`)

    svg
      .append("text")
      .attr("class", "axis-label")
      .attr("x", margin.left + width / 2)
      .attr("y", containerHeight - 5)
      .attr("text-anchor", "middle")
      .style("font-size", "12px")
      .style("fill", "#374151")
      .text("Período de Tiempo")

    // Cleanup function
    return () => {
      if (renderTimeout) {
        clearTimeout(renderTimeout)
      }
    }
  }, [processedData, selectedLayers, colourScheme, normalizeSliceWidths, showGridLines, currentMetricInfo])

  // Timeline rendering
  useEffect(() => {
    if (!processedData.length || !timelineSvgRef.current || !showTimeline) return

    const svg = d3.select(timelineSvgRef.current)
    svg.selectAll("*").remove()

    const timelineWidth = containerWidth - timelineMargin.left - timelineMargin.right
    const sliceHeight = 15

    // Time scales
    const minTimestamp = processedData[0].values[0]?.timestamp
    const lastSlice = processedData[processedData.length - 1]
    const maxTimestamp = lastSlice.values[lastSlice.values.length - 1]?.timestamp

    if (!minTimestamp || !maxTimestamp) return

    const xScaleTime = d3.scaleTime().domain([minTimestamp, maxTimestamp]).range([0, timelineWidth])

    const xScale = d3
      .scaleLinear()
      .domain([0, (maxTimestamp.getTime() - minTimestamp.getTime()) / 1000])
      .range([0, timelineWidth])

    const g = svg.append("g").attr("transform", `translate(${timelineMargin.left},${timelineMargin.top})`)

    // Timeline track
    g.append("line")
      .attr("class", "timeline-track")
      .attr("x2", timelineWidth)
      .attr("y1", sliceHeight / 2)
      .attr("y2", sliceHeight / 2)
      .attr("stroke", "#ddd")

    // Timeline events
    processedData.forEach((slice, index) => {
      if (slice.values.length === 0) return

      const eventG = g.append("g").attr("transform", `translate(${xScaleTime(slice.values[0].timestamp)}, 0)`)

      eventG
        .append("rect")
        .attr("class", `timeline-event ${index === activeIndex ? "selected" : ""}`)
        .attr("width", Math.max(xScale(slice.duration), 2))
        .attr("height", sliceHeight)
        .attr("fill", index === activeIndex ? currentMetricInfo.color : "#8889a0")
        .style("cursor", "pointer")
        .on("mouseover", () => setActiveIndex(index))
        .on("mouseout", () => setActiveIndex(null))

      // Triangle indicator for active slice
      if (index === activeIndex) {
        const triangleSymbol = d3.symbol().type(d3.symbolTriangle).size(36)
        eventG
          .append("path")
          .attr("class", "timeline-triangle")
          .attr("d", triangleSymbol)
          .attr("transform", `translate(${Math.max(xScale(slice.duration), 2) / 2}, -7) rotate(180)`)
          .attr("fill", currentMetricInfo.color)
      }
    })

    // Zoom gates
    if (zoomTransform) {
      const zoomDomain = zoomTransform.rescaleX(xScale).domain()
      g.append("line")
        .attr("class", "zoom-gate")
        .attr("x1", xScale(zoomDomain[0]))
        .attr("x2", xScale(zoomDomain[0]))
        .attr("y1", -sliceHeight / 2)
        .attr("y2", sliceHeight + sliceHeight / 2)
        .attr("stroke", "#000")

      g.append("line")
        .attr("class", "zoom-gate")
        .attr("x1", xScale(zoomDomain[1]))
        .attr("x2", xScale(zoomDomain[1]))
        .attr("y1", -sliceHeight / 2)
        .attr("y2", sliceHeight + sliceHeight / 2)
        .attr("stroke", "#000")
    }

    // Timeline axis
    const timeAxis = d3.axisBottom(xScaleTime).ticks(6)
    g.append("g")
      .attr("transform", `translate(0, ${sliceHeight})`)
      .call(timeAxis)
      .selectAll("text")
      .style("font-size", "0.7rem")
      .style("fill", "#7d7d7d")

    g.selectAll(".domain").style("display", "none")
    g.selectAll(".tick line").style("display", "none")
  }, [processedData, activeIndex, zoomTransform, showTimeline, currentMetricInfo])

  return (
    <div className="w-full space-y-4 bg-card">
      <div className="space-y-4 p-4 bg-card border border-border rounded-lg">
        {/* Header con selector de métrica */}
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold text-card-foreground">Análisis Sparkbox</h3>
          <div className="flex items-center space-x-3">
            <label className="text-sm font-medium text-muted-foreground">Variable de Calidad del Aire:</label>
            <Select value={currentMetric} onValueChange={setCurrentMetric}>
              <SelectTrigger className="w-48 bg-background border-border text-foreground">
                <SelectValue className="text-foreground" />
              </SelectTrigger>
              <SelectContent className="bg-card border border-border shadow-lg z-50">
                {METRICS.map((metric) => (
                  <SelectItem
                    key={metric.value}
                    value={metric.value}
                    className="text-foreground hover:bg-accent focus:bg-accent focus:text-accent-foreground"
                  >
                    <div className="flex items-center space-x-2">
                      <div className="w-3 h-3 rounded-full" style={{ backgroundColor: metric.color }} />
                      <span className="text-foreground font-medium">
                        {metric.label} ({metric.unit})
                      </span>
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Statistics Panel */}
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
          {/* Main Chart Area */}
          <div className="lg:col-span-3 space-y-4">
            {/* Main Chart */}
            <div className="border border-border rounded-lg p-4 bg-card shadow-sm">
              <svg ref={svgRef} width={containerWidth} height={containerHeight} className="w-full bg-card" />
            </div>

            {/* Timeline */}
            {showTimeline && (
              <div className="border border-border rounded-lg p-4 bg-card shadow-sm">
                <h4 className="text-sm font-medium mb-2 text-card-foreground">Línea de tiempo</h4>
                <svg ref={timelineSvgRef} width={containerWidth} height={timelineHeight} className="w-full bg-card" />
              </div>
            )}

            {/* Legend */}
            <div className="bg-card border border-border rounded-lg p-4 shadow-sm">
              <h4 className="text-sm font-medium mb-3 text-card-foreground">Leyenda</h4>
              <div className="flex flex-wrap items-center gap-6 text-xs text-muted-foreground">
                {selectedLayers["min-max"] && (
                  <div className="flex items-center space-x-2">
                    <div
                      className="w-4 h-3 border"
                      style={{
                        backgroundColor: `${currentMetricInfo.color}20`,
                        borderColor:
                          colourScheme === "lines" ? currentMetricInfo.color : `${currentMetricInfo.color}40`,
                      }}
                    />
                    <span>Rango min-max</span>
                  </div>
                )}
                {selectedLayers.quartiles && (
                  <div className="flex items-center space-x-2">
                    <div
                      className="w-4 h-3 border"
                      style={{
                        backgroundColor: `${currentMetricInfo.color}40`,
                        borderColor:
                          colourScheme === "lines" ? currentMetricInfo.color : `${currentMetricInfo.color}60`,
                      }}
                    />
                    <span>Cuartiles superior e inferior</span>
                  </div>
                )}
                {selectedLayers.median && (
                  <div className="flex items-center space-x-2">
                    <div className="w-4 h-0.5" style={{ backgroundColor: currentMetricInfo.color }} />
                    <span>Mediana</span>
                  </div>
                )}
                {selectedLayers.average && (
                  <div className="flex items-center space-x-2">
                    <div className="w-4 h-0.5 bg-orange-500" />
                    <span>Promedio</span>
                  </div>
                )}
                {selectedLayers["raw data"] && (
                  <div className="flex items-center space-x-2">
                    <div className="w-4 h-0.5 bg-gray-600" />
                    <span>Datos sin procesar</span>
                  </div>
                )}
              </div>
            </div>

            {/* Interaction Help */}
            <div className="bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg p-3">
              <div className="text-xs text-blue-700 dark:text-blue-300 flex items-center space-x-2">
                <span>💡</span>
                <span>
                  Pasa el cursor sobre las secciones para ver más detalles. Usa la rueda del ratón para hacer zoom.
                </span>
              </div>
            </div>
          </div>

          {/* Statistics Panel */}
          <div className="lg:col-span-1 space-y-4">
            <div className="bg-card border border-border rounded-lg p-4 shadow-sm sticky top-4">
              <h4 className="text-lg font-semibold mb-4 text-card-foreground flex items-center">
                <span className="mr-2">📊</span>
                Estadísticas
              </h4>
              {activeIndex !== null && processedData[activeIndex] ? (
                // Statistics for selected slice
                <div className="space-y-4">
                  <div className="border-b border-border pb-3">
                    <h5 className="font-medium text-card-foreground mb-2">Período Seleccionado</h5>
                    <p className="text-sm text-muted-foreground">{d3.timeFormat("%B %Y")(processedData[activeIndex].date)}</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {processedData[activeIndex].values.length} puntos de datos
                    </p>
                  </div>
                  <div className="space-y-3">
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-muted-foreground">Máximo:</span>
                      <span className="font-medium text-red-600">
                        {processedData[activeIndex].maxValue.toFixed(2)} {currentMetricInfo.unit}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-muted-foreground">Mínimo:</span>
                      <span className="font-medium text-green-600">
                        {processedData[activeIndex].minValue.toFixed(2)} {currentMetricInfo.unit}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-muted-foreground">Promedio:</span>
                      <span className="font-medium text-orange-600">
                        {processedData[activeIndex].avgValue.toFixed(2)} {currentMetricInfo.unit}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-muted-foreground">Mediana:</span>
                      <span className="font-medium" style={{ color: currentMetricInfo.color }}>
                        {processedData[activeIndex].medianValue.toFixed(2)} {currentMetricInfo.unit}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-muted-foreground">Q1:</span>
                      <span className="font-medium text-blue-600">
                        {processedData[activeIndex].lowerQuartileValue.toFixed(2)} {currentMetricInfo.unit}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-muted-foreground">Q3:</span>
                      <span className="font-medium text-purple-600">
                        {processedData[activeIndex].upperQuartileValue.toFixed(2)} {currentMetricInfo.unit}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-muted-foreground">Rango:</span>
                      <span className="font-medium text-muted-foreground">
                        {(processedData[activeIndex].maxValue - processedData[activeIndex].minValue).toFixed(2)}{" "}
                        {currentMetricInfo.unit}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-muted-foreground">IQR:</span>
                      <span className="font-medium text-indigo-600">
                        {(
                          processedData[activeIndex].upperQuartileValue - processedData[activeIndex].lowerQuartileValue
                        ).toFixed(2)}{" "}
                        {currentMetricInfo.unit}
                      </span>
                    </div>
                  </div>

                  {/* Mini visualization */}
                  <div className="mt-4 p-3 bg-gray-50 rounded-lg">
                    <h6 className="text-xs font-medium text-gray-700 mb-2">Distribución</h6>
                    <div className="w-full h-16 border rounded bg-white">
                      <svg width="100%" height="64" className="w-full h-full">
                        <g transform="translate(5,5)">
                          {processedData[activeIndex].values.slice(0, 30).map((point, i) => {
                            const x = (i * (100 - 10)) / 29
                            const y =
                              54 -
                              ((point.value - processedData[activeIndex].minValue) /
                                (processedData[activeIndex].maxValue - processedData[activeIndex].minValue)) *
                                50
                            return (
                              <circle
                                key={i}
                                cx={x}
                                cy={Math.max(2, Math.min(52, y))}
                                r="1.5"
                                fill={currentMetricInfo.color}
                                opacity="0.7"
                              />
                            )
                          })}
                        </g>
                      </svg>
                    </div>
                  </div>
                </div>
              ) : (
                // Overall dataset statistics
                <div className="space-y-4">
                  <div className="border-b border-border pb-3">
                    <h5 className="font-medium text-card-foreground mb-2">Dataset Completo</h5>
                    <p className="text-sm text-muted-foreground">{processedData.length} períodos de tiempo</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {processedData.reduce((sum, slice) => sum + slice.values.length, 0)} puntos totales
                    </p>
                  </div>
                  <div className="space-y-3">
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-muted-foreground">Máximo Global:</span>
                      <span className="font-medium text-red-600">
                        {Math.max(...processedData.map((d) => d.maxValue)).toFixed(2)} {currentMetricInfo.unit}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-muted-foreground">Mínimo Global:</span>
                      <span className="font-medium text-green-600">
                        {Math.min(...processedData.map((d) => d.minValue)).toFixed(2)} {currentMetricInfo.unit}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-muted-foreground">Promedio Global:</span>
                      <span className="font-medium text-orange-600">
                        {(processedData.reduce((sum, d) => sum + d.avgValue, 0) / processedData.length).toFixed(2)}{" "}
                        {currentMetricInfo.unit}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-muted-foreground">Mediana Global:</span>
                      <span className="font-medium" style={{ color: currentMetricInfo.color }}>
                        {d3.median(processedData.map((d) => d.medianValue))?.toFixed(2)} {currentMetricInfo.unit}
                      </span>
                    </div>
                  </div>

                  {/* Period overview */}
                  <div className="mt-4 p-3 bg-muted rounded-lg">
                    <h6 className="text-xs font-medium text-muted-foreground mb-2">Períodos Disponibles</h6>
                    <div className="text-xs text-muted-foreground">
                      <div>Desde: {d3.timeFormat("%b %Y")(processedData[0]?.date)}</div>
                      <div>Hasta: {d3.timeFormat("%b %Y")(processedData[processedData.length - 1]?.date)}</div>
                    </div>
                  </div>
                  <div className="text-xs text-muted-foreground italic text-center mt-4">
                    Selecciona un período para ver estadísticas detalladas
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Tooltip */}
      {tooltipData && (
        <div
          className="fixed z-50 bg-card border border-border rounded-lg shadow-lg p-3 pointer-events-none max-w-xs"
          style={{
            left: tooltipData.coordinates[0] + 10,
            top: tooltipData.coordinates[1] - 10,
            transform:
              tooltipData.coordinates[0] > window.innerWidth - 300 ? "translateX(-100%) translateX(-20px)" : "none",
          }}
        >
          <div className="text-sm font-medium text-card-foreground">
            {d3.timeFormat("%A, %B %e, %Y")(tooltipData.slice.date)}
          </div>
          <div className="text-xs text-muted-foreground mt-1">
            {tooltipData.referenceLine.title}: {tooltipData.referenceLine.value.toFixed(2)} {currentMetricInfo.unit}
          </div>
          <div className="mt-2">
            <div className="w-32 h-16 border border-border rounded bg-muted">
              <svg width="128" height="64" className="w-full h-full">
                <g transform="translate(5,5)">
                  {tooltipData.slice.values.slice(0, 24).map((point, i) => (
                    <circle
                      key={i}
                      cx={(i * 118) / 23}
                      cy={54 - (point.value / tooltipData.slice.maxValue) * 50}
                      r="1.5"
                      fill={currentMetricInfo.color}
                    />
                  ))}
                </g>
              </svg>
            </div>
            <div className="text-xs text-muted-foreground mt-1 text-center">
              {tooltipData.slice.values.length} puntos de datos
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
