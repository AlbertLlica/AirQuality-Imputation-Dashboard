"use client"

import { useEffect, useRef, useState } from "react"
import * as d3 from "d3"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import { Brain, AlertCircle, CheckCircle, Loader2, Zap, X, Grid3X3, Eye, EyeOff } from "lucide-react"
import { Progress } from "@/components/ui/progress"
import type { AnalysisFilters } from "@/components/AdvancedAnalysisFilters"
import type { AirQualityData } from "@/types"
import { useChartColors } from "@/lib/chart-colors"

// Funciones de cálculo IQR para detección de outliers
const calculateIQR = (values: number[]) => {
  if (values.length === 0) return { q1: 0, q3: 0, iqr: 0, lowerBound: 0, upperBound: 0 }
  
  const validValues = values.filter(v => !isNaN(v) && v !== null && v !== undefined)
  if (validValues.length < 4) return { q1: 0, q3: 0, iqr: 0, lowerBound: 0, upperBound: 0 }
  
  const sorted = validValues.sort((a, b) => a - b)
  const q1 = sorted[Math.floor(sorted.length * 0.25)]
  const q3 = sorted[Math.floor(sorted.length * 0.75)]
  const iqr = q3 - q1
  const lowerBound = q1 - 1.5 * iqr
  const upperBound = q3 + 1.5 * iqr
  
  return { q1, q3, iqr, lowerBound, upperBound }
}

const checkIsOutlier = (value: number, lowerBound: number, upperBound: number) => {
  return value < lowerBound || value > upperBound
}

const checkIsInRange = (value: number, lowerBound: number, upperBound: number) => {
  return value >= lowerBound && value <= upperBound
}



// Funciones de imputación para VISUALIZACIÓN TEMPORAL únicamente
const knnImputationPreview = (
  data: AirQualityData[],
  metric: string,
  k = 5,
): { time: Date; value: number; isImputed: boolean }[] => {
  const validData = data.filter((d) => {
    const value = d[metric as keyof AirQualityData] as number
    return !isNaN(value) && value !== null && value !== undefined
  })

  if (validData.length === 0) return []

  const imputedPoints: { time: Date; value: number; isImputed: boolean }[] = []

  data.forEach((item) => {
    const value = item[metric as keyof AirQualityData] as number
    if (isNaN(value) || value === null || value === undefined) {
      // Encontrar los k vecinos más cercanos basados en el tiempo
      const distances = validData.map((validItem) => ({
        item: validItem,
        distance: Math.abs(item.time.getTime() - validItem.time.getTime()),
        value: validItem[metric as keyof AirQualityData] as number,
      }))

      distances.sort((a, b) => a.distance - b.distance)
      const neighbors = distances.slice(0, Math.min(k, distances.length))

      // Calcular promedio ponderado por distancia temporal
      const weightedSum = neighbors.reduce((sum, neighbor) => {
        const weight = 1 / (neighbor.distance / (1000 * 60 * 60) + 1) // Peso basado en horas
        return sum + neighbor.value * weight
      }, 0)

      const totalWeight = neighbors.reduce((sum, neighbor) => {
        return sum + 1 / (neighbor.distance / (1000 * 60 * 60) + 1)
      }, 0)

      imputedPoints.push({
        time: item.time,
        value: Math.max(0, weightedSum / totalWeight),
        isImputed: true,
      })
    }
  })

  return imputedPoints
}

// Interpolación lineal - Algoritmo simple y eficiente
const linearInterpolationPreview = (
  data: AirQualityData[],
  metric: string,
): { time: Date; value: number; isImputed: boolean }[] => {
  const imputedPoints: { time: Date; value: number; isImputed: boolean }[] = []

  // Crear array con índices y valores
  const dataWithIndex = data.map((item, index) => ({
    index,
    time: item.time,
    value: item[metric as keyof AirQualityData] as number,
    isValid:
      !isNaN(item[metric as keyof AirQualityData] as number) &&
      (item[metric as keyof AirQualityData] as number) !== null &&
      (item[metric as keyof AirQualityData] as number) !== undefined,
  }))

  // Encontrar segmentos de valores faltantes
  for (let i = 0; i < dataWithIndex.length; i++) {
    if (!dataWithIndex[i].isValid) {
      // Encontrar el punto válido anterior
      let prevIndex = i - 1
      while (prevIndex >= 0 && !dataWithIndex[prevIndex].isValid) {
        prevIndex--
      }

      // Encontrar el punto válido siguiente
      let nextIndex = i + 1
      while (nextIndex < dataWithIndex.length && !dataWithIndex[nextIndex].isValid) {
        nextIndex++
      }

      let interpolatedValue = 0

      if (prevIndex >= 0 && nextIndex < dataWithIndex.length) {
        // Interpolación lineal entre dos puntos
        const prevValue = dataWithIndex[prevIndex].value
        const nextValue = dataWithIndex[nextIndex].value
        const prevTime = dataWithIndex[prevIndex].time.getTime()
        const nextTime = dataWithIndex[nextIndex].time.getTime()
        const currentTime = dataWithIndex[i].time.getTime()

        const ratio = (currentTime - prevTime) / (nextTime - prevTime)
        interpolatedValue = prevValue + ratio * (nextValue - prevValue)
      } else if (prevIndex >= 0) {
        // Solo hay punto anterior - usar ese valor
        interpolatedValue = dataWithIndex[prevIndex].value
      } else if (nextIndex < dataWithIndex.length) {
        // Solo hay punto siguiente - usar ese valor
        interpolatedValue = dataWithIndex[nextIndex].value
      } else {
        // No hay puntos válidos - usar 0
        interpolatedValue = 0
      }

      if (interpolatedValue > 0) {
        imputedPoints.push({
          time: dataWithIndex[i].time,
          value: Math.max(0, interpolatedValue),
          isImputed: true,
        })
      }
    }
  }

  return imputedPoints
}

// Promedio móvil - Algoritmo basado en ventana temporal
const movingAveragePreview = (
  data: AirQualityData[],
  metric: string,
  windowHours = 24, // Ventana de 24 horas
): { time: Date; value: number; isImputed: boolean }[] => {
  const imputedPoints: { time: Date; value: number; isImputed: boolean }[] = []
  const windowMs = windowHours * 60 * 60 * 1000

  data.forEach((item, index) => {
    const value = item[metric as keyof AirQualityData] as number
    if (isNaN(value) || value === null || value === undefined) {
      // Encontrar valores válidos en la ventana temporal
      const windowStart = item.time.getTime() - windowMs / 2
      const windowEnd = item.time.getTime() + windowMs / 2

      const valuesInWindow = data
        .filter((d) => {
          const dTime = d.time.getTime()
          const dValue = d[metric as keyof AirQualityData] as number
          return (
            dTime >= windowStart &&
            dTime <= windowEnd &&
            !isNaN(dValue) &&
            dValue !== null &&
            dValue !== undefined &&
            dValue > 0
          )
        })
        .map((d) => d[metric as keyof AirQualityData] as number)

      if (valuesInWindow.length > 0) {
        const average = d3.mean(valuesInWindow) || 0
        if (average > 0) {
          imputedPoints.push({
            time: item.time,
            value: average,
            isImputed: true,
          })
        }
      }
    }
  })

  return imputedPoints
}

// CSDI (simulado con interpolación lineal + promedio móvil)
const splineLikeImputationPreview = (
  data: AirQualityData[],
  metric: string,
  span = 5,
): { time: Date; value: number; isImputed: boolean }[] => {
  const imputedPoints: { time: Date; value: number; isImputed: boolean }[] = []

  const validData = data
    .map((item) => ({
      time: item.time,
      value: item[metric as keyof AirQualityData] as number,
    }))
    .filter((d) => !isNaN(d.value) && d.value !== null && d.value !== undefined)

  data.forEach((item) => {
    const value = item[metric as keyof AirQualityData] as number
    if (isNaN(value) || value === null || value === undefined) {
      // Buscar puntos vecinos más cercanos
      const distances = validData
        .map((d) => ({
          time: d.time,
          value: d.value,
          distance: Math.abs(d.time.getTime() - item.time.getTime()),
        }))
        .sort((a, b) => a.distance - b.distance)
        .slice(0, span)

      const weights = distances.map((d) => 1 / (d.distance / (1000 * 60 * 60) + 1))
      const weightedSum = distances.reduce((sum, d, i) => sum + d.value * weights[i], 0)
      const totalWeight = weights.reduce((sum, w) => sum + w, 0)

      const smoothValue = weightedSum / totalWeight

      if (smoothValue > 0) {
        imputedPoints.push({
          time: item.time,
          value: smoothValue,
          isImputed: true,
        })
      }
    }
  })

  return imputedPoints
}

const csdiImputationPreview = async (
  data: AirQualityData[],
  metric: string,
  onProgress?: (progress: number) => void,
): Promise<{ time: Date; value: number; isImputed: boolean }[]> => {
  try {
    onProgress?.(10)
    const splineLike = splineLikeImputationPreview(data, metric)
    onProgress?.(40)
    const linear = linearInterpolationPreview(data, metric)
    onProgress?.(70)

    const resultMap = new Map<string, { time: Date; spline?: number; linear?: number }>()

    splineLike.forEach((point) => {
      resultMap.set(point.time.toISOString(), { time: point.time, spline: point.value })
    })

    linear.forEach((point) => {
      const key = point.time.toISOString()
      if (resultMap.has(key)) {
        resultMap.get(key)!.linear = point.value
      } else {
        resultMap.set(key, { time: point.time, linear: point.value })
      }
    })

    const result: { time: Date; value: number; isImputed: boolean }[] = []
    resultMap.forEach(({ time, spline, linear }) => {
      let finalValue = 0
      if (spline !== undefined && linear !== undefined) {
        // Usar el valor más cercano al promedio local
        const neighbors = data
          .filter((d) => {
            const v = d[metric as keyof AirQualityData] as number
            return !isNaN(v) && v !== null && v !== undefined
          })
          .map((d) => d[metric as keyof AirQualityData] as number)

        const avg = d3.mean(neighbors) || 0
        const diffSpline = Math.abs(spline - avg)
        const diffLinear = Math.abs(linear - avg)
        finalValue = diffSpline < diffLinear ? spline : linear
      } else if (spline !== undefined) {
        finalValue = spline
      } else if (linear !== undefined) {
        finalValue = linear
      }

      if (finalValue >= 0) {
        result.push({
          time,
          value: finalValue,
          isImputed: true,
        })
      }
    })

    onProgress?.(100)
    console.log(`CSDI (Spline + Lineal): ${result.length} puntos imputados para ${metric}`)
    return result
  } catch (error) {
    console.error("Error en CSDI con spline-like:", error)
    onProgress?.(0)
    throw error
  }
}

// PrisTI (simulado con KNN + promedio móvil)
const pristiImputationPreview = async (
  data: AirQualityData[],
  metric: string,
  onProgress?: (progress: number) => void,
): Promise<{ time: Date; value: number; isImputed: boolean }[]> => {
  try {
    onProgress?.(10)
    const knn = knnImputationPreview(data, metric)
    onProgress?.(40)
    const movAvg = movingAveragePreview(data, metric)
    onProgress?.(70)

    // Combinar resultados basados en las fechas
    const resultMap = new Map<string, { time: Date; values: number[] }>()
    ;[...knn, ...movAvg].forEach((point) => {
      const key = point.time.toISOString()
      if (!resultMap.has(key)) {
        resultMap.set(key, { time: point.time, values: [point.value] })
      } else {
        resultMap.get(key)!.values.push(point.value)
      }
    })

    const averaged = Array.from(resultMap.values())
      .map((entry) => ({
        time: entry.time,
        value: entry.values.reduce((sum, v) => sum + v, 0) / entry.values.length,
        isImputed: true,
      }))
      .filter((point) => point.value >= 0)

    onProgress?.(100)
    console.log(`PrisTI (simulado): ${averaged.length} puntos imputados para ${metric}`)
    return averaged
  } catch (error) {
    console.error("Error en PrisTI simulado:", error)
    onProgress?.(0)
    throw error
  }
}

interface TimeSeriesChartProps {
  data: AirQualityData[]
  metrics: string[]
  timeScale: "hours" | "days" | "weeks"
  selectedTimeRange: { start: Date; end: Date } | null
  advancedFilters: AnalysisFilters
}

const METRICS = [
  { key: "PM25_Concentration", label: "PM2.5", color: "#dc2626", unit: "μg/m³" },
  { key: "PM10_Concentration", label: "PM10", color: "#ea580c", unit: "μg/m³" },
  { key: "NO2_Concentration", label: "NO2", color: "#ca8a04", unit: "μg/m³" },
  { key: "CO_Concentration", label: "CO", color: "#16a34a", unit: "mg/m³" },
  { key: "O3_Concentration", label: "O3", color: "#2563eb", unit: "μg/m³" },
  { key: "SO2_Concentration", label: "SO2", color: "#7c3aed", unit: "μg/m³" },
]

// Colores específicos para métodos de imputación - Colores más suaves y visibles
const IMPUTATION_COLORS = {
  knn: "#10b981", // Verde esmeralda
  linear: "#ec4899", // Rosa
  moving: "#06b6d4", // Cian
  csdi: "#f59e0b", // Ámbar
  pristi: "#f97316", // Naranja
}

// Tipo para notificaciones
interface Notification {
  id: string
  type: "loading" | "success" | "error"
  method: "csdi" | "pristi"
  message: string
  progress?: number
}

export default function TimeSeriesChart({
  data,
  metrics,
  timeScale,
  selectedTimeRange,
  advancedFilters,
}: TimeSeriesChartProps) {
  const svgRef = useRef<SVGSVGElement>(null)
  const timelineSvgRef = useRef<SVGSVGElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [visibleMetrics, setVisibleMetrics] = useState<Set<string>>(new Set(metrics))
  const [aggregation, setAggregation] = useState<"hour" | "day" | "week">("day")
  const [imputationMethods, setImputationMethods] = useState<Set<string>>(new Set())
  const [zoomTransform, setZoomTransform] = useState<d3.ZoomTransform | null>(null)
  const [showGrid, setShowGrid] = useState(true)
  const [enableAnimations, setEnableAnimations] = useState(false) // Solo animaciones al cargar nueva estación
  const [hasLoadedStation, setHasLoadedStation] = useState(false)
  const previousDataLength = useRef<number>(0)
  const chartColors = useChartColors()

  // Estados para notificaciones
  const [notifications, setNotifications] = useState<Notification[]>([])

  // Estados para CSDI
  const [isLoadingCSDI, setIsLoadingCSDI] = useState(false)
  const [csdiPredictions, setCsdiPredictions] = useState<
    Map<string, { time: Date; value: number; isImputed: boolean }[]>
  >(new Map())

  // Estados para PrisTI
  const [isLoadingPrisTI, setIsLoadingPrisTI] = useState(false)
  const [pristiPredictions, setPristiPredictions] = useState<
    Map<string, { time: Date; value: number; isImputed: boolean }[]>
  >(new Map())

  // Función para agregar notificación
  const addNotification = (notification: Omit<Notification, "id">) => {
    const id = Math.random().toString(36).substr(2, 9)
    setNotifications((prev) => [...prev, { ...notification, id }])

    // Auto-remover notificaciones de éxito después de 3 segundos
    if (notification.type === "success") {
      setTimeout(() => {
        removeNotification(id)
      }, 3000)
    }
  }

  // Función para remover notificación
  const removeNotification = (id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id))
  }

  // Función para actualizar progreso de notificación
  const updateNotificationProgress = (method: "csdi" | "pristi", progress: number) => {
    setNotifications((prev) => prev.map((n) => (n.method === method && n.type === "loading" ? { ...n, progress } : n)))
  }

  const toggleMetric = (metric: string) => {
    const newVisible = new Set(visibleMetrics)
    if (newVisible.has(metric)) {
      newVisible.delete(metric)
    } else {
      newVisible.add(metric)
    }
    setVisibleMetrics(newVisible)
  }

  const toggleImputationMethod = async (method: string) => {
    const newMethods = new Set(imputationMethods)
    if (newMethods.has(method)) {
      newMethods.delete(method)
    } else {
      newMethods.add(method)
      // Si se activa CSDI, cargar predicciones automáticamente
      if (method === "csdi") {
        await loadCSDIPredictions()
      }
      // Si se activa PrisTI, cargar predicciones automáticamente
      if (method === "pristi") {
        await loadPrisTIPredictions()
      }
    }
    setImputationMethods(newMethods)
  }

  // Cargar predicciones CSDI
  const loadCSDIPredictions = async () => {
    setIsLoadingCSDI(true)
    addNotification({
      type: "loading",
      method: "csdi",
      message: "Cargando modelo CSDI...",
      progress: 0,
    })

    try {
      const predictions = new Map()
      const metricsArray = Array.from(visibleMetrics)

      for (let i = 0; i < metricsArray.length; i++) {
        const metricKey = metricsArray[i]
        updateNotificationProgress("csdi", (i / metricsArray.length) * 100)

        const prediction = await csdiImputationPreview(data, metricKey, (progress) => {
          const overallProgress = (i / metricsArray.length) * 100 + progress / metricsArray.length
          updateNotificationProgress("csdi", overallProgress)
        })

        predictions.set(metricKey, prediction)
      }

      setCsdiPredictions(predictions)

      // Remover notificación de carga y agregar de éxito
      setNotifications((prev) => prev.filter((n) => !(n.method === "csdi" && n.type === "loading")))
      addNotification({
        type: "success",
        method: "csdi",
        message: `Modelo CSDI cargado - ${predictions.size} métricas procesadas`,
      })
    } catch (error) {
      // Remover notificación de carga y agregar de error
      setNotifications((prev) => prev.filter((n) => !(n.method === "csdi" && n.type === "loading")))
      addNotification({
        type: "error",
        method: "csdi",
        message: "Error al cargar modelo CSDI: " + (error as Error).message,
      })
      setCsdiPredictions(new Map())

      // Remover CSDI de métodos activos si hay error
      setImputationMethods((prev) => {
        const newMethods = new Set(prev)
        newMethods.delete("csdi")
        return newMethods
      })
    } finally {
      setIsLoadingCSDI(false)
    }
  }

  // Cargar predicciones PrisTI
  const loadPrisTIPredictions = async () => {
    setIsLoadingPrisTI(true)
    addNotification({
      type: "loading",
      method: "pristi",
      message: "Cargando modelo PrisTI...",
      progress: 0,
    })

    try {
      const predictions = new Map()
      const metricsArray = Array.from(visibleMetrics)

      for (let i = 0; i < metricsArray.length; i++) {
        const metricKey = metricsArray[i]
        updateNotificationProgress("pristi", (i / metricsArray.length) * 100)

        const prediction = await pristiImputationPreview(data, metricKey, (progress) => {
          const overallProgress = (i / metricsArray.length) * 100 + progress / metricsArray.length
          updateNotificationProgress("pristi", overallProgress)
        })

        predictions.set(metricKey, prediction)
      }

      setPristiPredictions(predictions)

      // Remover notificación de carga y agregar de éxito
      setNotifications((prev) => prev.filter((n) => !(n.method === "pristi" && n.type === "loading")))
      addNotification({
        type: "success",
        method: "pristi",
        message: `Modelo PrisTI cargado - ${predictions.size} métricas procesadas`,
      })
    } catch (error) {
      // Remover notificación de carga y agregar de error
      setNotifications((prev) => prev.filter((n) => !(n.method === "pristi" && n.type === "loading")))
      addNotification({
        type: "error",
        method: "pristi",
        message: "Error al cargar modelo PrisTI: " + (error as Error).message,
      })
      setPristiPredictions(new Map())

      // Remover PrisTI de métodos activos si hay error
      setImputationMethods((prev) => {
        const newMethods = new Set(prev)
        newMethods.delete("pristi")
        return newMethods
      })
    } finally {
      setIsLoadingPrisTI(false)
    }
  }

  // Regenerar predicciones CSDI cuando cambien las métricas visibles
  useEffect(() => {
    if (imputationMethods.has("csdi")) {
      const generatePredictions = async () => {
        setIsLoadingCSDI(true)
        addNotification({
          type: "loading",
          method: "csdi",
          message: "Actualizando predicciones CSDI...",
          progress: 0,
        })

        try {
          const predictions = new Map()
          const newMetrics = Array.from(visibleMetrics).filter((metric) => !csdiPredictions.has(metric))

          // Mantener predicciones existentes
          for (const [metric, prediction] of csdiPredictions.entries()) {
            if (visibleMetrics.has(metric)) {
              predictions.set(metric, prediction)
            }
          }

          // Generar nuevas predicciones solo para métricas que no las tienen
          for (let i = 0; i < newMetrics.length; i++) {
            const metricKey = newMetrics[i]
            updateNotificationProgress("csdi", (i / newMetrics.length) * 100)

            const prediction = await csdiImputationPreview(data, metricKey, (progress) => {
              const overallProgress = (i / newMetrics.length) * 100 + progress / newMetrics.length
              updateNotificationProgress("csdi", overallProgress)
            })

            predictions.set(metricKey, prediction)
          }

          setCsdiPredictions(predictions)

          // Remover notificación de carga
          setNotifications((prev) => prev.filter((n) => !(n.method === "csdi" && n.type === "loading")))

          if (newMetrics.length > 0) {
            addNotification({
              type: "success",
              method: "csdi",
              message: `CSDI actualizado - ${newMetrics.length} nuevas métricas`,
            })
          }
        } catch (error) {
          setNotifications((prev) => prev.filter((n) => !(n.method === "csdi" && n.type === "loading")))
          console.error("Error regenerando predicciones CSDI:", error)
        } finally {
          setIsLoadingCSDI(false)
        }
      }

      generatePredictions()
    }
  }, [visibleMetrics, data])

  // Regenerar predicciones PrisTI cuando cambien las métricas visibles
  useEffect(() => {
    if (imputationMethods.has("pristi")) {
      const generatePredictions = async () => {
        setIsLoadingPrisTI(true)
        addNotification({
          type: "loading",
          method: "pristi",
          message: "Actualizando predicciones PrisTI...",
          progress: 0,
        })

        try {
          const predictions = new Map()
          const newMetrics = Array.from(visibleMetrics).filter((metric) => !pristiPredictions.has(metric))

          // Mantener predicciones existentes
          for (const [metric, prediction] of pristiPredictions.entries()) {
            if (visibleMetrics.has(metric)) {
              predictions.set(metric, prediction)
            }
          }

          // Generar nuevas predicciones solo para métricas que no las tienen
          for (let i = 0; i < newMetrics.length; i++) {
            const metricKey = newMetrics[i]
            updateNotificationProgress("pristi", (i / newMetrics.length) * 100)

            const prediction = await pristiImputationPreview(data, metricKey, (progress) => {
              const overallProgress = (i / newMetrics.length) * 100 + progress / newMetrics.length
              updateNotificationProgress("pristi", overallProgress)
            })

            predictions.set(metricKey, prediction)
          }

          setPristiPredictions(predictions)

          // Remover notificación de carga
          setNotifications((prev) => prev.filter((n) => !(n.method === "pristi" && n.type === "loading")))

          if (newMetrics.length > 0) {
            addNotification({
              type: "success",
              method: "pristi",
              message: `PrisTI actualizado - ${newMetrics.length} nuevas métricas`,
            })
          }
        } catch (error) {
          setNotifications((prev) => prev.filter((n) => !(n.method === "pristi" && n.type === "loading")))
          console.error("Error regenerando predicciones PrisTI:", error)
        } finally {
          setIsLoadingPrisTI(false)
        }
      }

      generatePredictions()
    }
  }, [visibleMetrics, data])

  useEffect(() => {
    if (!data.length || !svgRef.current || !containerRef.current) return

    const svg = d3.select(svgRef.current)
    svg.selectAll("*").remove()

    const container = containerRef.current
    const containerRect = container.getBoundingClientRect()
    const width = Math.max(800, containerRect.width - 40)
    const height = 500
    const margin = { top: 20, right: 120, bottom: 60, left: 80 }
    const innerWidth = width - margin.left - margin.right
    const innerHeight = height - margin.top - margin.bottom

    svg.attr("width", width).attr("height", height)

    // Aplicar filtros de desvanecimiento por serie individual
    let filteredData = data
    
            if (advancedFilters.showOutliers || advancedFilters.showInRange) {
      filteredData = data.filter((d) => {
        // Verificar cada métrica visible
        for (const metricKey of visibleMetrics) {
          const value = d[metricKey as keyof AirQualityData] as number
          
          // Para datos faltantes: mostrar solo los puntos donde hay datos faltantes
          if (advancedFilters.highlightMissing) {
            const hasMissingData = Array.from(visibleMetrics).some(metric => {
              const metricValue = d[metric as keyof AirQualityData] as number
              return isNaN(metricValue) || metricValue === null || metricValue === undefined
            })
            if (!hasMissingData) {
              return false
            }
          }
          
          if (isNaN(value) || value === null || value === undefined) continue
          
          // Calcular rango IQR para esta métrica específica
          const metricValues = data
            .map(d => d[metricKey as keyof AirQualityData] as number)
            .filter(v => !isNaN(v) && v !== null && v !== undefined)
          
          if (metricValues.length < 4) continue // Necesitamos al menos 4 valores para IQR
          
          const { q1, q3, iqr, lowerBound, upperBound } = calculateIQR(metricValues)
          
                     const isOutlierValue = checkIsOutlier(value, lowerBound, upperBound)
           const isInRangeValue = checkIsInRange(value, lowerBound, upperBound)
          
                     // Para outliers: mostrar solo los que están fuera del rango
           if (advancedFilters.showOutliers && !isOutlierValue) {
             return false
           }
           
           // Para ver rango: mostrar solo los que están dentro del rango
           if (advancedFilters.showInRange && !isInRangeValue) {
             return false
           }
        }
        return true
      })
    }

    // Agregar datos por período
    const timeFormat = aggregation === "hour" ? d3.timeHour : aggregation === "day" ? d3.timeDay : d3.timeWeek

    const aggregatedData = d3.rollup(
      filteredData,
      (values) => {
        const result: any = { time: values[0].time, count: values.length }
        METRICS.forEach((metric) => {
          const validValues = values
            .map((d) => d[metric.key as keyof AirQualityData] as number)
            .filter((v) => !isNaN(v) && v !== null && v !== undefined)
          result[metric.key] = validValues.length > 0 ? d3.mean(validValues) || 0 : Number.NaN
        })
        return result
      },
      (d) => timeFormat(d.time),
    )

    const timeSeriesData = Array.from(aggregatedData, ([time, values]) => ({
      time,
      ...values,
    })).sort((a, b) => a.time.getTime() - b.time.getTime())

    if (timeSeriesData.length === 0) {
      const g = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`)
      g.append("text")
        .attr("x", innerWidth / 2)
        .attr("y", innerHeight / 2)
        .attr("text-anchor", "middle")
        .style("font-size", "16px")
        .style("fill", "#6b7280")
        .text("No hay datos disponibles")
      return
    }

    // Escalas
    const xScale = d3
      .scaleTime()
      .domain(d3.extent(timeSeriesData, (d) => d.time) as [Date, Date])
      .range([0, innerWidth])

    const allValues = timeSeriesData.flatMap((d) =>
      Array.from(visibleMetrics)
        .map((metric) => d[metric])
        .filter((v) => !isNaN(v) && v !== null && v !== undefined),
    )

    // Incluir valores imputados en el dominio Y para preview
    if (imputationMethods.size > 0) {
      Array.from(visibleMetrics).forEach((metricKey) => {
        if (imputationMethods.has("knn")) {
          const knnPreview = knnImputationPreview(data, metricKey)
          allValues.push(...knnPreview.map((p) => p.value))
        }
        if (imputationMethods.has("linear")) {
          const linearPreview = linearInterpolationPreview(data, metricKey)
          allValues.push(...linearPreview.map((p) => p.value))
        }
        if (imputationMethods.has("moving")) {
          const movingPreview = movingAveragePreview(data, metricKey)
          allValues.push(...movingPreview.map((p) => p.value))
        }
        if (imputationMethods.has("csdi") && csdiPredictions.has(metricKey)) {
          const csdiPreview = csdiPredictions.get(metricKey) || []
          allValues.push(...csdiPreview.map((p) => p.value))
        }
        if (imputationMethods.has("pristi") && pristiPredictions.has(metricKey)) {
          const pristiPreview = pristiPredictions.get(metricKey) || []
          allValues.push(...pristiPreview.map((p) => p.value))
        }
      })
    }

    const yScale = d3
      .scaleLinear()
      .domain([0, d3.max(allValues) || 100])
      .nice()
      .range([innerHeight, 0])

    // Setup zoom
    const zoom = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, 10])
      .translateExtent([
        [0, 0],
        [width, height],
      ])
      .on("zoom", (event) => {
        const transform = event.transform
        setZoomTransform(transform)
        renderChart(transform)
      })

    svg.call(zoom)

    const renderChart = (transform?: d3.ZoomTransform) => {
      const currentTransform = transform || zoomTransform || d3.zoomIdentity
      const zoomedXScale = currentTransform.rescaleX(xScale)

      const g = svg.select(".main-group")
      if (g.empty()) {
        svg
          .append("defs")
          .append("clipPath")
          .attr("id", "clip")
          .append("rect")
          .attr("width", innerWidth)
          .attr("height", innerHeight)

        const mainG = svg
          .append("g")
          .attr("class", "main-group")
          .attr("transform", `translate(${margin.left},${margin.top})`)

        mainG.append("g").attr("class", "chart-content").attr("clip-path", "url(#clip)")
        mainG.append("g").attr("class", "grid-lines")
        mainG.append("g").attr("class", "y-axis")
        mainG.append("g").attr("class", "x-axis").attr("transform", `translate(0,${innerHeight})`)
      }

      const chartContent = svg.select(".chart-content")
      const gridLines = svg.select(".grid-lines")

      // Limpiar contenido anterior
      chartContent.selectAll("*").remove()
      gridLines.selectAll("*").remove()

      // Renderizar grid si está habilitado
      if (showGrid) {
        // Grid horizontal
        const yTicks = yScale.ticks(8)
        gridLines
          .selectAll(".grid-horizontal")
          .data(yTicks)
          .enter()
          .append("line")
          .attr("class", "grid-horizontal")
          .attr("x1", 0)
          .attr("x2", innerWidth)
          .attr("y1", (d) => yScale(d))
          .attr("y2", (d) => yScale(d))
          .attr("stroke", "#f3f4f6")
          .attr("stroke-width", 1)
          .attr("opacity", 0)
          .transition()
          .duration(enableAnimations ? 300 : 0)
          .attr("opacity", 0.8)

        // Grid vertical
        const xTicks = zoomedXScale.ticks(10)
        gridLines
          .selectAll(".grid-vertical")
          .data(xTicks)
          .enter()
          .append("line")
          .attr("class", "grid-vertical")
          .attr("x1", (d) => zoomedXScale(d))
          .attr("x2", (d) => zoomedXScale(d))
          .attr("y1", 0)
          .attr("y2", innerHeight)
          .attr("stroke", "#f3f4f6")
          .attr("stroke-width", 1)
          .attr("opacity", 0)
          .transition()
          .duration(enableAnimations ? 300 : 0)
          .attr("opacity", 0.6)
      }

      // Línea generadora con zoom
      const line = d3
        .line<any>()
        .x((d) => zoomedXScale(d.time))
        .y((d, i, arr) => {
          const metric = (arr as any).__metric__
          return yScale(d[metric] || 0)
        })
        .curve(d3.curveMonotoneX)
        .defined((d, i, arr) => {
          const metric = (arr as any).__metric__
          return !isNaN(d[metric]) && d[metric] !== null && d[metric] !== undefined
        })

      // Función helper para renderizar segmentos de imputación con animación
      const renderImputationSegments = (
        imputedData: { time: Date; value: number; isImputed: boolean }[],
        metricKey: string,
        color: string,
        dashArray: string,
        methodName: string,
      ) => {
        if (imputedData.length === 0) return

        const aggregated = d3.rollup(
          imputedData,
          (values) => ({
            time: values[0].time,
            value: d3.mean(values.map((v) => v.value)) || 0,
            isImputed: true,
          }),
          (d) => timeFormat(d.time),
        )

        const timeSeriesImputedData = Array.from(aggregated, ([time, values]) => ({
          time,
          [metricKey]: values.value,
          isImputed: values.isImputed,
        })).sort((a, b) => a.time.getTime() - b.time.getTime())

        const segments: any[][] = []
        let currentSegment: any[] = []

        // VALIDACIÓN ESTRICTA: Solo agregar puntos donde REALMENTE faltan datos originales
        timeSeriesImputedData.forEach((imputedPoint) => {
          const originalPoint = timeSeriesData.find((orig) => orig.time.getTime() === imputedPoint.time.getTime())

          // Verificación múltiple para asegurar que es un valor faltante
          const isOriginalMissing =
            !originalPoint ||
            isNaN(originalPoint[metricKey]) ||
            originalPoint[metricKey] === null ||
            originalPoint[metricKey] === undefined

          if (isOriginalMissing) {
            currentSegment.push(imputedPoint)
          } else {
            // Si encontramos un valor original válido, terminar el segmento actual
            if (currentSegment.length > 0) {
              segments.push([...currentSegment])
              currentSegment = []
            }
          }
        })

        // No olvidar el último segmento
        if (currentSegment.length > 0) {
          segments.push(currentSegment)
        }

        // Solo dibujar si hay segmentos válidos (espacios vacíos)
        if (segments.length === 0) {
          console.log(`${methodName}: No hay espacios vacíos para imputar en ${metricKey}`)
          return
        }

        console.log(`${methodName}: Dibujando ${segments.length} segmentos de imputación para ${metricKey}`)

        // Dibujar segmentos SOLO en espacios vacíos con animación
        segments.forEach((segment, segmentIndex) => {
          if (segment.length > 0) {
            const segmentData = segment.map((d) => ({ ...d }))
            ;(segmentData as any).__metric__ = metricKey

            // Línea punteada de imputación con animación
            const path = chartContent
              .append("path")
              .datum(segmentData)
              .attr("fill", "none")
              .attr("stroke", color)
              .attr("stroke-width", 3)
              .attr("stroke-opacity", 0)
              .attr("stroke-dasharray", dashArray)
              .attr("d", line)

            if (enableAnimations) {
              // Animación de aparición de línea
              const totalLength = (path.node() as SVGPathElement)?.getTotalLength() || 0
              path
                .attr("stroke-dasharray", `${totalLength} ${totalLength}`)
                .attr("stroke-dashoffset", totalLength)
                .transition()
                .duration(1000)
                .ease(d3.easeLinear)
                .attr("stroke-dashoffset", 0)
                .attr("stroke-opacity", 0.9)
                .on("end", () => {
                  path.attr("stroke-dasharray", dashArray)
                })
            } else {
              path.attr("stroke-opacity", 0.9)
            }

            // Puntos imputados con animación
            const dots = chartContent
              .selectAll(`.${methodName}-dot-${metricKey}-${segmentIndex}`)
              .data(segment)
              .enter()
              .append("circle")
              .attr("class", `${methodName}-dot-${metricKey}-${segmentIndex}`)
              .attr("cx", (d) => zoomedXScale(d.time))
              .attr("cy", (d) => yScale(d[metricKey]))
              .attr("r", 0)
              .attr("fill", color)
              .attr("stroke", "white")
              .attr("stroke-width", 2)
              .attr("opacity", 0)

            if (enableAnimations) {
              dots
                .transition()
                .duration(800)
                .delay((d, i) => i * 50)
                .ease(d3.easeBounceOut)
                .attr("r", 4)
                .attr("opacity", 0.9)
            } else {
              dots.attr("r", 4).attr("opacity", 0.9)
            }

            // Conexiones suaves SOLO a puntos originales válidos
            const segmentStart = segment[0]
            const segmentEnd = segment[segment.length - 1]

            // Buscar punto original válido ANTERIOR al segmento
            const prevOriginalPoint = timeSeriesData
              .filter(
                (d) =>
                  d.time < segmentStart.time &&
                  !isNaN(d[metricKey]) &&
                  d[metricKey] !== null &&
                  d[metricKey] !== undefined &&
                  d[metricKey] > 0,
              )
              .sort((a, b) => b.time.getTime() - a.time.getTime())[0]

            // Buscar punto original válido POSTERIOR al segmento
            const nextOriginalPoint = timeSeriesData
              .filter(
                (d) =>
                  d.time > segmentEnd.time &&
                  !isNaN(d[metricKey]) &&
                  d[metricKey] !== null &&
                  d[metricKey] !== undefined &&
                  d[metricKey] > 0,
              )
              .sort((a, b) => a.time.getTime() - a.time.getTime())[0]

            // Línea de conexión al punto anterior (si existe) con animación
            if (prevOriginalPoint) {
              const connectionLine = chartContent
                .append("line")
                .attr("x1", zoomedXScale(prevOriginalPoint.time))
                .attr("y1", yScale(prevOriginalPoint[metricKey]))
                .attr("x2", zoomedXScale(prevOriginalPoint.time))
                .attr("y2", yScale(prevOriginalPoint[metricKey]))
                .attr("stroke", color)
                .attr("stroke-width", 1)
                .attr("stroke-opacity", 0)
                .attr("stroke-dasharray", "2,2")

              if (enableAnimations) {
                connectionLine
                  .transition()
                  .duration(600)
                  .delay(200)
                  .attr("x2", zoomedXScale(segmentStart.time))
                  .attr("y2", yScale(segmentStart[metricKey]))
                  .attr("stroke-opacity", 0.5)
              } else {
                connectionLine
                  .attr("x2", zoomedXScale(segmentStart.time))
                  .attr("y2", yScale(segmentStart[metricKey]))
                  .attr("stroke-opacity", 0.5)
              }
            }

            // Línea de conexión al punto posterior (si existe) con animación
            if (nextOriginalPoint) {
              const connectionLine = chartContent
                .append("line")
                .attr("x1", zoomedXScale(segmentEnd.time))
                .attr("y1", yScale(segmentEnd[metricKey]))
                .attr("x2", zoomedXScale(segmentEnd.time))
                .attr("y2", yScale(segmentEnd[metricKey]))
                .attr("stroke", color)
                .attr("stroke-width", 1)
                .attr("stroke-opacity", 0)
                .attr("stroke-dasharray", "2,2")

              if (enableAnimations) {
                connectionLine
                  .transition()
                  .duration(600)
                  .delay(400)
                  .attr("x2", zoomedXScale(nextOriginalPoint.time))
                  .attr("y2", yScale(nextOriginalPoint[metricKey]))
                  .attr("stroke-opacity", 0.5)
              } else {
                connectionLine
                  .attr("x2", zoomedXScale(nextOriginalPoint.time))
                  .attr("y2", yScale(nextOriginalPoint[metricKey]))
                  .attr("stroke-opacity", 0.5)
              }
            }
          }
        })
      }

      // Dibujar líneas para cada métrica visible con animación
      Array.from(visibleMetrics).forEach((metricKey, index) => {
        const metric = METRICS.find((m) => m.key === metricKey)
        if (!metric) return

        const lineData = timeSeriesData.map((d) => ({ ...d }))
        ;(lineData as any).__metric__ = metricKey

        // Calcular estadísticas IQR para esta métrica
        const metricValues = data
          .map(d => d[metricKey as keyof AirQualityData] as number)
          .filter(v => !isNaN(v) && v !== null && v !== undefined)
        
        const { lowerBound, upperBound } = calculateIQR(metricValues)
        
        // Determinar opacidad basada en filtros
        let finalOpacity = 0.85
        
        // Desvanecer la serie principal cuando se muestran datos faltantes
        if (advancedFilters.highlightMissing) {
          finalOpacity = 0.1 // Muy baja opacidad para que se vean los datos faltantes
        }
        
        // Si hay filtros de outliers o rango activos, aplicar filtrado específico
        if (advancedFilters.showOutliers || advancedFilters.showInRange) {
          // Filtrar los datos de la línea basado en los criterios IQR
          const filteredLineData = lineData.filter((d) => {
            const value = d[metricKey]
            if (isNaN(value) || value === null || value === undefined) return false
            
            if (advancedFilters.showOutliers) {
              return checkIsOutlier(value, lowerBound, upperBound)
            }
            
            if (advancedFilters.showInRange) {
              return checkIsInRange(value, lowerBound, upperBound)
            }
            
            return true
          })
          
          // Actualizar los datos de la línea con los filtrados
          ;(lineData as any).__metric__ = metricKey
          lineData.length = 0
          filteredLineData.forEach(d => lineData.push(d))
        }
        

        
        // Desvanecer líneas principales cuando se están comparando métodos de imputación
        if (advancedFilters.compareImputationMethods.length > 0) {
          finalOpacity = 0.05 // Muy baja opacidad para que solo se vean los métodos de imputación
        }
        
        // Línea original con animación
        const path = chartContent
          .append("path")
          .datum(lineData)
          .attr("fill", "none")
          .attr("stroke", metric.color)
          .attr("stroke-width", 2.5)
          .attr("stroke-opacity", 0)
          .attr("d", line)

        if (enableAnimations) {
          // Animación de aparición de línea principal
          const totalLength = (path.node() as SVGPathElement)?.getTotalLength() || 0
          path
            .attr("stroke-dasharray", `${totalLength} ${totalLength}`)
            .attr("stroke-dashoffset", totalLength)
            .transition()
            .duration(1500)
            .delay(index * 200)
            .ease(d3.easeLinear)
            .attr("stroke-dashoffset", 0)
            .attr("stroke-opacity", finalOpacity)
            .on("end", () => {
              path.attr("stroke-dasharray", "none")
            })
        } else {
          path.attr("stroke-opacity", finalOpacity)
        }

        // Renderizar puntos individuales de datos faltantes en las líneas principales
        if (advancedFilters.highlightMissing) {
          const missingPoints = lineData.filter((d) => {
            const value = d[metricKey]
            return isNaN(value) || value === null || value === undefined
          })

          // Renderizar puntos rojos para datos faltantes en las líneas principales
          missingPoints.forEach((point) => {
            const missingPoint = chartContent
              .append("circle")
              .attr("class", `missing-point-${metricKey}`)
              .attr("cx", zoomedXScale(point.time))
              .attr("cy", yScale(0)) // Posicionar en la parte inferior del gráfico
              .attr("r", 4)
              .attr("fill", "#000000")
              .attr("stroke", "white")
              .attr("stroke-width", 2)
              .attr("opacity", 0.9)

            // Agregar tooltip
            missingPoint
              .append("title")
              .text(`${metric.label}: Dato faltante - ${d3.timeFormat("%Y-%m-%d %H:%M")(point.time)}`)
          })
        }

        // Renderizar métodos de imputación según la selección
        setTimeout(
          async () => {
            // Renderizar métodos seleccionados en advancedFilters
            if (advancedFilters.compareImputationMethods.length > 0) {
              if (advancedFilters.compareImputationMethods.includes("knn")) {
                const knnPreview = knnImputationPreview(data, metricKey)
                renderImputationSegments(knnPreview, metricKey, IMPUTATION_COLORS.knn, "8,4", "knn")
              }

              if (advancedFilters.compareImputationMethods.includes("linear")) {
                const linearPreview = linearInterpolationPreview(data, metricKey)
                renderImputationSegments(linearPreview, metricKey, IMPUTATION_COLORS.linear, "4,8", "linear")
              }

              if (advancedFilters.compareImputationMethods.includes("moving")) {
                const movingPreview = movingAveragePreview(data, metricKey)
                renderImputationSegments(movingPreview, metricKey, IMPUTATION_COLORS.moving, "12,4", "moving")
              }

              if (advancedFilters.compareImputationMethods.includes("csdi")) {
                try {
                  const csdiPreview = await csdiImputationPreview(data, metricKey)
                  renderImputationSegments(csdiPreview, metricKey, IMPUTATION_COLORS.csdi, "6,2", "csdi")
                } catch (error) {
                  console.error("Error generando vista previa CSDI:", error)
                }
              }

              if (advancedFilters.compareImputationMethods.includes("pristi")) {
                try {
                  const pristiPreview = await pristiImputationPreview(data, metricKey)
                  renderImputationSegments(pristiPreview, metricKey, IMPUTATION_COLORS.pristi, "3,6", "pristi")
                } catch (error) {
                  console.error("Error generando vista previa PrisTI:", error)
                }
              }
            }
            
            // Renderizar métodos seleccionados individualmente (botones de vista previa)
            if (imputationMethods.has("knn")) {
              const knnPreview = knnImputationPreview(data, metricKey)
              renderImputationSegments(knnPreview, metricKey, IMPUTATION_COLORS.knn, "8,4", "knn")
            }

            if (imputationMethods.has("linear")) {
              const linearPreview = linearInterpolationPreview(data, metricKey)
              renderImputationSegments(linearPreview, metricKey, IMPUTATION_COLORS.linear, "4,8", "linear")
            }

            if (imputationMethods.has("moving")) {
              const movingPreview = movingAveragePreview(data, metricKey)
              renderImputationSegments(movingPreview, metricKey, IMPUTATION_COLORS.moving, "12,4", "moving")
            }

            if (imputationMethods.has("csdi")) {
              try {
                console.log(`Generando vista previa CSDI para ${metricKey}...`)
                const csdiPreview = await csdiImputationPreview(data, metricKey)
                console.log(`CSDI generó ${csdiPreview.length} puntos para ${metricKey}`)
                renderImputationSegments(csdiPreview, metricKey, IMPUTATION_COLORS.csdi, "6,2", "csdi")
              } catch (error) {
                console.error("Error generando vista previa CSDI:", error)
              }
            }

            if (imputationMethods.has("pristi")) {
              try {
                console.log(`Generando vista previa PrisTI para ${metricKey}...`)
                const pristiPreview = await pristiImputationPreview(data, metricKey)
                console.log(`PrisTI generó ${pristiPreview.length} puntos para ${metricKey}`)
                renderImputationSegments(pristiPreview, metricKey, IMPUTATION_COLORS.pristi, "3,6", "pristi")
              } catch (error) {
                console.error("Error generando vista previa PrisTI:", error)
              }
            }
          },
          enableAnimations ? index * 200 + 800 : 0,
        )
      })

      // Renderizar indicadores de datos faltantes si está habilitado
      if (advancedFilters.highlightMissing) {
        Array.from(visibleMetrics).forEach((metricKey) => {
          const metric = METRICS.find((m) => m.key === metricKey)
          if (!metric) return

          // Encontrar todos los puntos con datos faltantes
          const missingDataPoints = timeSeriesData.filter((d) => {
            const value = d[metricKey]
            return isNaN(value) || value === null || value === undefined
          })

          // Renderizar cruces (X) para indicar datos faltantes
          missingDataPoints.forEach((point) => {
            const crossG = chartContent
              .append("g")
              .attr("class", `missing-data-cross-${metricKey}`)
              .attr("transform", `translate(${zoomedXScale(point.time)},${yScale(0)})`)

            // Línea diagonal de la cruz
            crossG
              .append("line")
              .attr("x1", -6)
              .attr("x2", 6)
              .attr("y1", -6)
              .attr("y2", 6)
              .attr("stroke", "#000000")
              .attr("stroke-width", 2)
              .attr("opacity", 0.8)

            // Línea diagonal inversa de la cruz
            crossG
              .append("line")
              .attr("x1", -6)
              .attr("x2", 6)
              .attr("y1", 6)
              .attr("y2", -6)
              .attr("stroke", "#000000")
              .attr("stroke-width", 2)
              .attr("opacity", 0.8)

            // Agregar tooltip para mostrar información del dato faltante
            crossG
              .append("title")
              .text(`${metric.label}: Dato faltante - ${d3.timeFormat("%Y-%m-%d %H:%M")(point.time)}`)
          })

          // Encontrar gaps en los datos y conectarlos con líneas punteadas
          const gaps: { start: Date; end: Date; startValue: number; endValue: number }[] = []
          
          for (let i = 0; i < timeSeriesData.length - 1; i++) {
            const current = timeSeriesData[i]
            const next = timeSeriesData[i + 1]
            
            const currentValue = current[metricKey]
            const nextValue = next[metricKey]
            
            // Detectar si hay un gap (valor faltante)
            if ((isNaN(currentValue) || currentValue === null || currentValue === undefined) &&
                (isNaN(nextValue) || nextValue === null || nextValue === undefined)) {
              
              // Buscar el último valor válido antes del gap
              let lastValidValue = 0
              let lastValidTime = current.time
              for (let j = i - 1; j >= 0; j--) {
                const prevValue = timeSeriesData[j][metricKey]
                if (!isNaN(prevValue) && prevValue !== null && prevValue !== undefined) {
                  lastValidValue = prevValue
                  lastValidTime = timeSeriesData[j].time
                  break
                }
              }
              
              // Buscar el siguiente valor válido después del gap
              let nextValidValue = 0
              let nextValidTime = next.time
              for (let j = i + 1; j < timeSeriesData.length; j++) {
                const futureValue = timeSeriesData[j][metricKey]
                if (!isNaN(futureValue) && futureValue !== null && futureValue !== undefined) {
                  nextValidValue = futureValue
                  nextValidTime = timeSeriesData[j].time
                  break
                }
              }
              
              // Si es el primer gap, agregar desde el inicio
              if (gaps.length === 0 || gaps[gaps.length - 1].end.getTime() !== current.time.getTime()) {
                gaps.push({
                  start: lastValidTime,
                  end: nextValidTime,
                  startValue: lastValidValue,
                  endValue: nextValidValue
                })
              } else {
                // Extender el gap existente
                gaps[gaps.length - 1].end = nextValidTime
                gaps[gaps.length - 1].endValue = nextValidValue
              }
            }
          }

          // Dibujar líneas punteadas conectando desde último valor hasta siguiente
          gaps.forEach((gap) => {
            const gapData = [
              { time: gap.start, value: gap.startValue },
              { time: gap.end, value: gap.endValue }
            ]

            const gapLine = d3
              .line<{ time: Date; value: number }>()
              .x((d) => zoomedXScale(d.time))
              .y((d) => yScale(d.value))
              .curve(d3.curveLinear)

            chartContent
              .append("path")
              .datum(gapData)
              .attr("fill", "none")
              .attr("stroke", "#000000")
              .attr("stroke-width", 2)
              .attr("stroke-opacity", 0.6)
              .attr("stroke-dasharray", "8,4")
              .attr("d", gapLine)
              .append("title")
              .text(`${metric.label}: Período sin datos`)
          })
        })
      }

      // Ejes con animación y mejor styling
      const xAxis = d3.axisBottom(zoomedXScale).tickFormat(d3.timeFormat("%m/%d") as any)
      const yAxisGroup = svg.select(".y-axis")
      const xAxisGroup = svg.select(".x-axis")

      if (enableAnimations) {
        xAxisGroup
          .transition()
          .duration(500)
          .call(xAxis)
          .selectAll("text")
          .style("font-size", "12px")
          .style("fill", "#4b5563")
          .style("font-weight", "500")

        yAxisGroup
          .transition()
          .duration(500)
          .call(d3.axisLeft(yScale))
          .selectAll("text")
          .style("font-size", "12px")
          .style("fill", "#4b5563")
          .style("font-weight", "500")
      } else {
        xAxisGroup
          .call(xAxis)
          .selectAll("text")
          .style("font-size", "12px")
          .style("fill", "#4b5563")
          .style("font-weight", "500")
        yAxisGroup
          .call(d3.axisLeft(yScale))
          .selectAll("text")
          .style("font-size", "12px")
          .style("fill", "#4b5563")
          .style("font-weight", "500")
      }

      // Styling para las líneas de los ejes
      svg.selectAll(".domain").attr("stroke", "#d1d5db").attr("stroke-width", 1)
      svg.selectAll(".tick line").attr("stroke", "#d1d5db").attr("stroke-width", 1)

      // Leyenda con animación
      const legend = svg.select(".legend")
      if (legend.empty()) {
        svg
          .append("g")
          .attr("class", "legend")
          .attr("transform", `translate(${margin.left + innerWidth + 20}, ${margin.top + 20})`)
      }

      svg.select(".legend").selectAll("*").remove()

      let legendIndex = 0

      // Leyenda para métricas originales con animación
      Array.from(visibleMetrics).forEach((metricKey, index) => {
        const metric = METRICS.find((m) => m.key === metricKey)
        if (!metric) return

        const legendItem = svg
          .select(".legend")
          .append("g")
          .attr("transform", `translate(0, ${legendIndex * 25})`)
          .attr("opacity", 0)

        if (enableAnimations) {
          legendItem
            .transition()
            .duration(400)
            .delay(index * 100)
            .attr("opacity", 1)
        } else {
          legendItem.attr("opacity", 1)
        }

        legendItem
          .append("line")
          .attr("x1", 0)
          .attr("x2", 20)
          .attr("y1", 0)
          .attr("y2", 0)
          .attr("stroke", metric.color)
          .attr("stroke-width", 3)

        legendItem
          .append("text")
          .attr("x", 25)
          .attr("y", 0)
          .attr("dy", "0.35em")
          .style("font-size", "12px")
          .style("fill", "#374151")
          .style("font-weight", "500")
          .text(metric.label)

        legendIndex++
      })

      // Leyenda para datos faltantes si está habilitado
      if (advancedFilters.highlightMissing) {
        const missingLegendItem = svg
          .select(".legend")
          .append("g")
          .attr("transform", `translate(0, ${legendIndex * 25})`)
          .attr("opacity", 0)

        if (enableAnimations) {
          missingLegendItem
            .transition()
            .duration(400)
            .delay(Array.from(visibleMetrics).length * 100)
            .attr("opacity", 1)
        } else {
          missingLegendItem.attr("opacity", 1)
        }

        // Cruz para indicar datos faltantes
        missingLegendItem
          .append("line")
          .attr("x1", 5)
          .attr("x2", 15)
          .attr("y1", -5)
          .attr("y2", 5)
          .attr("stroke", "#000000")
          .attr("stroke-width", 2)

        missingLegendItem
          .append("line")
          .attr("x1", 5)
          .attr("x2", 15)
          .attr("y1", 5)
          .attr("y2", -5)
          .attr("stroke", "#000000")
          .attr("stroke-width", 2)

        missingLegendItem
          .append("text")
          .attr("x", 25)
          .attr("y", 0)
          .attr("dy", "0.35em")
          .style("font-size", "12px")
          .style("fill", "#374151")
          .style("font-weight", "500")
          .text("Datos faltantes")

        legendIndex++
      }

      // Leyenda para métodos de imputación con animación
      const imputationLegend = [
        { key: "knn", label: "KNN", color: IMPUTATION_COLORS.knn, dash: "8,4" },
        { key: "linear", label: "Interpolación", color: IMPUTATION_COLORS.linear, dash: "4,8" },
        { key: "moving", label: "Promedio Móvil", color: IMPUTATION_COLORS.moving, dash: "12,4" },
        { key: "csdi", label: "CSDI (Diffusion)", color: IMPUTATION_COLORS.csdi, dash: "6,2" },
        { key: "pristi", label: "PrisTI (AQI)", color: IMPUTATION_COLORS.pristi, dash: "3,6" },
      ]

      imputationLegend.forEach((method, methodIndex) => {
        if (imputationMethods.has(method.key)) {
          const legendItem = svg
            .select(".legend")
            .append("g")
            .attr("transform", `translate(0, ${legendIndex * 25})`)
            .attr("opacity", 0)

          if (enableAnimations) {
            legendItem
              .transition()
              .duration(400)
              .delay(Array.from(visibleMetrics).length * 100 + methodIndex * 100)
              .attr("opacity", 1)
          } else {
            legendItem.attr("opacity", 1)
          }

          legendItem
            .append("line")
            .attr("x1", 0)
            .attr("x2", 20)
            .attr("y1", 0)
            .attr("y2", 0)
            .attr("stroke", method.color)
            .attr("stroke-width", 3)
            .attr("stroke-dasharray", method.dash)
            .attr("opacity", 0.9)

          legendItem
            .append("text")
            .attr("x", 25)
            .attr("y", 0)
            .attr("dy", "0.35em")
            .style("font-size", "12px")
            .style("fill", "#374151")
            .style("font-weight", "500")
            .text(`${method.label} (Preview)`)

          legendIndex++
        }
      })
    }

    renderChart()

    // Labels con animación y mejor styling
    const yLabel = svg
      .append("text")
      .attr("transform", "rotate(-90)")
      .attr("y", 15)
      .attr("x", 0 - height / 2)
      .attr("dy", "1em")
      .style("text-anchor", "middle")
      .style("font-size", "14px")
      .style("fill", "#374151")
      .style("font-weight", "600")
      .style("opacity", 0)
      .text("Concentración")

    const xLabel = svg
      .append("text")
      .attr("transform", `translate(${width / 2}, ${height - 10})`)
      .style("text-anchor", "middle")
      .style("font-size", "14px")
      .style("fill", "#374151")
      .style("font-weight", "600")
      .style("opacity", 0)
      .text("Fecha")

    if (enableAnimations) {
      yLabel.transition().duration(600).delay(1000).style("opacity", 1)
      xLabel.transition().duration(600).delay(1200).style("opacity", 1)
    } else {
      yLabel.style("opacity", 1)
      xLabel.style("opacity", 1)
    }
  }, [
    data,
    visibleMetrics,
    aggregation,
    metrics,
    imputationMethods,
    zoomTransform,
    csdiPredictions,
    pristiPredictions,
    showGrid,
    enableAnimations,
    advancedFilters,
    hasLoadedStation,
  ])

  // Detectar cuando se carga una nueva estación para habilitar animaciones
  useEffect(() => {
    if (data.length > 0) {
      // Si es la primera vez que se cargan datos o si los datos han cambiado significativamente
      if (!hasLoadedStation || data.length !== previousDataLength.current) {
        setEnableAnimations(true)
        setHasLoadedStation(true)
        previousDataLength.current = data.length
        
        // Deshabilitar animaciones después de un tiempo
        const timer = setTimeout(() => {
          setEnableAnimations(false)
        }, 3000) // 3 segundos para que se completen las animaciones
        
        return () => clearTimeout(timer)
      }
    }
  }, [data, hasLoadedStation])

  // Timeline rendering con animación
  useEffect(() => {
    if (!data.length || !timelineSvgRef.current) return

    const svg = d3.select(timelineSvgRef.current)
    svg.selectAll("*").remove()

    const timelineWidth = 800
    const timelineHeight = 60
    const timelineMargin = { top: 10, right: 20, bottom: 30, left: 80 }
    const innerTimelineWidth = timelineWidth - timelineMargin.left - timelineMargin.right
    const innerTimelineHeight = timelineHeight - timelineMargin.top - timelineMargin.bottom

    svg.attr("width", timelineWidth).attr("height", timelineHeight)

    const timeExtent = d3.extent(data, (d) => d.time) as [Date, Date]
    const timelineXScale = d3.scaleTime().domain(timeExtent).range([0, innerTimelineWidth])

    const g = svg.append("g").attr("transform", `translate(${timelineMargin.left},${timelineMargin.top})`)

    // Timeline track con animación
    const track = g
      .append("line")
      .attr("x1", 0)
      .attr("x2", 0)
      .attr("y1", innerTimelineHeight / 2)
      .attr("y2", innerTimelineHeight / 2)
      .attr("stroke", "#d1d5db")
      .attr("stroke-width", 2)

    if (enableAnimations) {
      track.transition().duration(800).attr("x2", innerTimelineWidth)
    } else {
      track.attr("x2", innerTimelineWidth)
    }

    // Data density visualization con animación
    const monthlyData = d3.rollup(
      data,
      (values) => values.length,
      (d) => d3.timeMonth(d.time),
    )

    const maxDensity = d3.max(Array.from(monthlyData.values())) || 1

    const densityBars = Array.from(monthlyData.entries()).map(([month, count], index) => {
      const x = timelineXScale(month)
      const height = (count / maxDensity) * (innerTimelineHeight - 10)

      const bar = g
        .append("rect")
        .attr("x", x - 2)
        .attr("y", innerTimelineHeight / 2)
        .attr("width", 4)
        .attr("height", 0)
        .attr("fill", "#3b82f6")
        .attr("opacity", 0)

      if (enableAnimations) {
        bar
          .transition()
          .duration(600)
          .delay(index * 50 + 400)
          .attr("y", (innerTimelineHeight - height) / 2)
          .attr("height", height)
          .attr("opacity", 0.7)
      } else {
        bar
          .attr("y", (innerTimelineHeight - height) / 2)
          .attr("height", height)
          .attr("opacity", 0.7)
      }

      return bar
    })

    // Zoom brush con animación
    if (zoomTransform && zoomTransform.k > 1) {
      const zoomedDomain = zoomTransform.rescaleX(d3.scaleTime().domain(timeExtent).range([0, 800])).domain()
      const brushStart = timelineXScale(zoomedDomain[0])
      const brushEnd = timelineXScale(zoomedDomain[1])

      const brush = g
        .append("rect")
        .attr("x", brushStart)
        .attr("y", 0)
        .attr("width", 0)
        .attr("height", innerTimelineHeight)
        .attr("fill", "rgba(59, 130, 246, 0.2)")
        .attr("stroke", "#3b82f6")
        .attr("stroke-width", 1)
        .attr("opacity", 0)

      if (enableAnimations) {
        brush
          .transition()
          .duration(400)
          .attr("width", brushEnd - brushStart)
          .attr("opacity", 1)
      } else {
        brush.attr("width", brushEnd - brushStart).attr("opacity", 1)
      }
    }

    // Timeline axis con animación
    const timelineAxis = d3.axisBottom(timelineXScale).ticks(6)
    const axisGroup = g.append("g").attr("transform", `translate(0, ${innerTimelineHeight})`).attr("opacity", 0)

    if (enableAnimations) {
      axisGroup
        .transition()
        .duration(500)
        .delay(800)
        .attr("opacity", 1)
        .call(timelineAxis)
        .selectAll("text")
        .style("font-size", "10px")
        .style("fill", "#6b7280")
        .style("font-weight", "500")
    } else {
      axisGroup
        .attr("opacity", 1)
        .call(timelineAxis)
        .selectAll("text")
        .style("font-size", "10px")
        .style("fill", "#6b7280")
        .style("font-weight", "500")
    }

    // Styling para el eje del timeline
    axisGroup.selectAll(".domain").attr("stroke", "#d1d5db")
    axisGroup.selectAll(".tick line").attr("stroke", "#d1d5db")
  }, [data, zoomTransform, enableAnimations])

  return (
    <div className="space-y-4 bg-card">
      {/* Controles */}
      <div className="flex flex-wrap gap-4 items-center p-4 bg-muted rounded-lg border border-border">
        <div className="flex gap-2">
          <span className="text-sm font-medium text-muted-foreground">Agregación:</span>
          {["hour", "day", "week"].map((agg) => (
            <Button
              key={agg}
              variant={aggregation === agg ? "default" : "outline"}
              size="sm"
              onClick={() => setAggregation(agg as any)}
            >
              {agg === "hour" ? "Hora" : agg === "day" ? "Día" : "Semana"}
            </Button>
          ))}
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <Switch id="show-grid" checked={showGrid} onCheckedChange={setShowGrid} />
            <Label htmlFor="show-grid" className="text-sm flex items-center gap-1">
              <Grid3X3 className="w-4 h-4" />
              Grid
            </Label>
          </div>

          <div className="flex items-center gap-2">
            <Switch id="enable-animations" checked={enableAnimations} onCheckedChange={setEnableAnimations} />
            <Label htmlFor="enable-animations" className="text-sm">
              Animaciones
            </Label>
          </div>
        </div>

        <div className="flex gap-2 flex-wrap">
          <span className="text-sm font-medium text-muted-foreground">Vista Previa de Imputación:</span>
          {[
            { key: "knn", label: "KNN", color: IMPUTATION_COLORS.knn },
            { key: "linear", label: "Interpolación", color: IMPUTATION_COLORS.linear },
            { key: "moving", label: "Promedio Móvil", color: IMPUTATION_COLORS.moving },
            { key: "csdi", label: "CSDI", color: IMPUTATION_COLORS.csdi, icon: Brain },
            { key: "pristi", label: "PrisTI", color: IMPUTATION_COLORS.pristi, icon: Zap },
          ].map((method) => (
            <Button
              key={method.key}
              variant={imputationMethods.has(method.key) ? "default" : "outline"}
              size="sm"
              onClick={() => toggleImputationMethod(method.key)}
              disabled={(method.key === "csdi" && isLoadingCSDI) || (method.key === "pristi" && isLoadingPrisTI)}
              className={
                imputationMethods.has(method.key) ? `border-2 hover:bg-opacity-80` : `border-2 hover:bg-gray-50`
              }
              style={{
                borderColor: method.color,
                backgroundColor: imputationMethods.has(method.key) ? method.color : "transparent",
                color: imputationMethods.has(method.key) ? "white" : method.color,
              }}
            >
              {method.key === "csdi" && isLoadingCSDI && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}
              {method.key === "pristi" && isLoadingPrisTI && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}
              {method.key === "csdi" && !isLoadingCSDI && method.icon && <Brain className="w-4 h-4 mr-1" />}
              {method.key === "pristi" && !isLoadingPrisTI && method.icon && <Zap className="w-4 h-4 mr-1" />}
              {method.label}
            </Button>
          ))}
        </div>
      </div>

      {/* Selector de métricas */}
      <Card className="border border-border shadow-sm bg-card">
        <CardHeader className="pb-3">
          <CardTitle className="text-lg text-card-foreground flex items-center gap-2">
            Variables de Calidad del Aire
            <Badge variant="outline" className="text-xs">
              {visibleMetrics.size} de {METRICS.length} activas
            </Badge>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2">
            {METRICS.map((metric) => (
              <Badge
                key={metric.key}
                variant={visibleMetrics.has(metric.key) ? "default" : "outline"}
                className="cursor-pointer hover:opacity-80 transition-all duration-200 flex items-center gap-1 px-3 py-1"
                style={{
                  backgroundColor: visibleMetrics.has(metric.key) ? metric.color : "transparent",
                  borderColor: metric.color,
                  color: visibleMetrics.has(metric.key) ? "white" : metric.color,
                }}
                onClick={() => toggleMetric(metric.key)}
              >
                {visibleMetrics.has(metric.key) ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                {metric.label} ({metric.unit})
              </Badge>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Timeline */}
      <Card className="border border-border shadow-sm bg-card">
        <CardContent className="p-4">
          <h4 className="text-sm font-medium mb-2 text-card-foreground">Línea de Tiempo y Densidad de Datos</h4>
          <svg ref={timelineSvgRef} className="w-full"></svg>
          <p className="text-xs text-muted-foreground mt-2">
            💡 Usa la rueda del ratón en el gráfico principal para hacer zoom. La zona azul muestra el área visible.
          </p>
        </CardContent>
      </Card>

      {/* Gráfico */}
      <Card className="border border-border shadow-sm bg-card">
        <CardContent className="p-0">
          <div ref={containerRef} className="w-full">
            <svg ref={svgRef} className="w-full bg-card rounded-lg"></svg>
          </div>
        </CardContent>
      </Card>



      {/* Sistema de notificaciones en esquina inferior derecha */}
      <div className="fixed bottom-4 right-4 z-50 space-y-2 max-w-sm">
        {notifications.map((notification) => (
          <div
            key={notification.id}
            className={`
              transform transition-all duration-300 ease-in-out
              ${notification.type === "loading" ? "animate-pulse" : ""}
              ${notification.type === "success" ? "animate-in slide-in-from-right" : ""}
              ${notification.type === "error" ? "animate-in slide-in-from-right" : ""}
            `}
          >
            <Card className="shadow-lg border-l-4 border-l-blue-500 bg-card">
              <CardContent className="p-4">
                <div className="flex items-start justify-between">
                  <div className="flex items-center space-x-2 flex-1">
                    {notification.type === "loading" && <Loader2 className="w-4 h-4 animate-spin text-blue-500" />}
                    {notification.type === "success" && <CheckCircle className="w-4 h-4 text-green-500" />}
                    {notification.type === "error" && <AlertCircle className="w-4 h-4 text-red-500" />}
                    {notification.method === "csdi" && <Brain className="w-4 h-4 text-blue-600" />}
                    {notification.method === "pristi" && <Zap className="w-4 h-4 text-purple-600" />}
                    <div className="flex-1">
                      <p className="text-sm font-medium text-card-foreground">{notification.message}</p>
                      {notification.type === "loading" && notification.progress !== undefined && (
                        <div className="mt-2">
                          <Progress value={notification.progress} className="w-full h-2" />
                          <p className="text-xs text-muted-foreground mt-1">{Math.round(notification.progress)}%</p>
                        </div>
                      )}
                    </div>
                  </div>
                  {notification.type !== "loading" && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => removeNotification(notification.id)}
                      className="h-6 w-6 p-0 hover:bg-accent"
                    >
                      <X className="w-3 h-3" />
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        ))}
      </div>
    </div>
  )
}
