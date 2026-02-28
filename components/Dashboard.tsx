"use client"

import { useState, useEffect, useMemo } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import {
  MapPin,
  Calendar,
  TrendingUp,
  BarChart3,
  PanelLeftClose,
  PanelLeftOpen,
  Loader2,
  AlertCircle,
  Minus,
  Plus,
} from "lucide-react"
import { ThemeToggle } from "@/components/theme-toggle"
import { highlightSync } from "@/lib/highlight-sync"

import SparkboxLite from "@/components/visualizations/SparkboxLite"
import EChartsTimeSeries from "@/components/visualizations/EChartsTimeSeries"
import RadialSeriesEChart from "@/components/visualizations/RadialSeriesEChart"
import ChinaHierarchicalMap from "@/components/visualizations/ChinaHierarchicalMap"
import MissingValuesCalendar from "@/components/visualizations/MissingValuesCalendar"
import { type AnalysisFilters } from "@/components/AdvancedAnalysisFilters"
import { loadAirQualityData, getDataStatistics } from "@/lib/dataLoader"
import type { AirQualityData, Station, City, District } from "@/types"

export default function Dashboard() {
  const [collapsedCards, setCollapsedCards] = useState<Record<string, boolean>>({})
  const [data, setData] = useState<AirQualityData[]>([])
  const [stations, setStations] = useState<Station[]>([])
  const [cities, setCities] = useState<City[]>([])
  const [districts, setDistricts] = useState<District[]>([])
  const [selectedCity, setSelectedCity] = useState<City | null>(null)
  const [selectedDistrict, setSelectedDistrict] = useState<District | null>(null)
  const [selectedStation, setSelectedStation] = useState<Station | null>(null)
  const [selectedMetric] = useState("PM25_Concentration")
  const [timeScale] = useState<"hours" | "days" | "weeks">("hours")
  const [selectedTimeRange, setSelectedTimeRange] = useState<{ start: Date; end: Date } | null>(null)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [loadingProgress, setLoadingProgress] = useState("")
  const [advancedFilters, setAdvancedFilters] = useState<AnalysisFilters>({
    showOutliers: false,
    highlightMissing: false,
    showInRange: false,
    compareImputationMethods: [],
    imputationDifferenceThreshold: 10,
    activeFilters: [],
  })

  const metrics = [
    "PM25_Concentration",
    "PM10_Concentration",
    "NO2_Concentration",
    "CO_Concentration",
    "O3_Concentration",
    "SO2_Concentration",
  ]

  // Load data on component mount
  useEffect(() => {
    const loadData = async () => {
      try {
        setLoading(true)
        setLoadingProgress("Iniciando carga de datos...")

        const result = await loadAirQualityData()

        setData(result.airQuality)
        setStations(result.stations)
        setCities(result.cities)
        setDistricts(result.districts)

        // Don't set any city by default - show all cities at first
        // User can click on any city to explore

        setLoadingProgress("Datos cargados exitosamente")
      } catch (err) {
        setError(err instanceof Error ? err.message : "Error loading data")
        
      } finally {
        setLoading(false)
      }
    }

    loadData()
  }, [])

  // Aplicar filtro temporal global (para que mapas y series respeten rangos/filtrado AQI)
  const timeFilteredData = useMemo(() => {
    if (!selectedTimeRange) return data
    const start = selectedTimeRange.start.getTime()
    const end = selectedTimeRange.end.getTime()
    return data.filter(d => {
      const t = new Date(d.time).getTime()
      return t >= start && t <= end
    })
  }, [data, selectedTimeRange])

  // Filter data by selected entity sobre el dataset ya filtrado temporalmente
  const filteredData = selectedStation 
    ? timeFilteredData.filter((d) => d.station_id === selectedStation.station_id)
    : selectedDistrict
    ? timeFilteredData.filter((d) => d.district_id === selectedDistrict.district_id)
    : selectedCity
    ? timeFilteredData.filter((d) => d.city_id === selectedCity.city_id)
    : []

  // Get data statistics for current entity
  const dataStats = filteredData.length > 0 ? getDataStatistics(filteredData) : null

  const toggleCard = (id: string) => {
    setCollapsedCards(prev => ({ ...prev, [id]: !prev[id] }))
  }

  const ResizableCard = ({
    id,
    title,
    icon,
    children,
  }: {
    id: string
    title: React.ReactNode
    icon: React.ReactNode
    children: React.ReactNode
  }) => {
    const isCollapsed = collapsedCards[id]
    return (
      <div
        className="resizable-card"
        style={{
          resize: "vertical",
          overflow: "hidden",
          minHeight: isCollapsed ? "64px" : "220px",
          maxHeight: "900px",
        }}
      >
        <Card className="chart-container card-hover h-full flex flex-col">
          <CardHeader className="pb-2 flex flex-row items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {icon}
              <CardTitle className="text-lg flex items-center gap-2">{title}</CardTitle>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={() => toggleCard(id)}
              title={isCollapsed ? "Mostrar" : "Ocultar"}
            >
              {isCollapsed ? <Plus className="h-4 w-4" /> : <Minus className="h-4 w-4" />}
            </Button>
          </CardHeader>
          {!isCollapsed && <CardContent className="pt-0 flex-1 overflow-auto">{children}</CardContent>}
        </Card>
      </div>
    )
  }

  const handleAdvancedFiltersChange = (filters: AnalysisFilters) => {
    setAdvancedFilters(filters)
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="h-8 w-8 animate-spin mx-auto mb-4 text-primary" />
          <p className="text-muted-foreground mb-2">Cargando datos de calidad del aire...</p>
          {loadingProgress && <p className="text-sm text-muted-foreground">{loadingProgress}</p>}
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center max-w-md">
          <AlertCircle className="h-12 w-12 text-destructive mx-auto mb-4" />
          <h3 className="text-lg font-medium text-foreground mb-2">Error cargando datos</h3>
          <p className="text-destructive mb-4 text-sm whitespace-pre-line">{error}</p>
          <Button onClick={() => window.location.reload()}>Reintentar</Button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="flex">
        {/* Sidebar */}
        <div
          className={`${
            sidebarCollapsed ? "w-12" : "w-80"
          } sidebar-transition bg-card border-r border-border flex-shrink-0`}
        >
          <div className="p-4 border-b border-border">
            <div className="flex items-center justify-between">
              {!sidebarCollapsed && (
                <div>
                  <h1 className="text-lg font-semibold text-card-foreground">Monitor AQI</h1>
                  <p className="text-sm text-muted-foreground">Calidad del Aire</p>
                </div>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
                className="h-8 w-8 p-0"
              >
                {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
              </Button>
            </div>
          </div>

          {!sidebarCollapsed && (
            <div className="p-4 space-y-4">
              {/* Current Selection */}
              <Card className="chart-container card-hover">
                <CardContent className="p-3 space-y-2">
                  {!selectedCity && !selectedDistrict && !selectedStation && (
                    <div className="text-xs text-center text-muted-foreground">
                      Haz clic en cualquier ciudad del mapa para explorar
                    </div>
                  )}
                  
                  {selectedCity && (
                    <div>
                      <div className="text-xs font-medium text-primary mb-1">Ciudad:</div>
                      <div className="text-sm text-primary">{selectedCity.name_english}</div>
                      <div className="text-xs text-muted-foreground mb-2">
                        ID: {selectedCity.city_id}
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-full h-7 text-xs"
                        onClick={() => {
                          setSelectedCity(null)
                          setSelectedDistrict(null)
                          setSelectedStation(null)
                        }}
                      >
                        ← Volver a ver todas las ciudades
                      </Button>
                    </div>
                  )}
                  
                  {selectedDistrict && selectedCity && (
                    <div className="pt-2 border-t border-border">
                      <div className="text-xs font-medium text-primary mb-1">Distrito:</div>
                      <div className="text-sm text-primary">{selectedDistrict.name_english}</div>
                      <div className="text-xs text-muted-foreground mb-2">
                        ID: {selectedDistrict.district_id}
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-full h-7 text-xs"
                        onClick={() => {
                          setSelectedDistrict(null)
                          setSelectedStation(null)
                        }}
                      >
                        ← Volver a distritos
                      </Button>
                    </div>
                  )}
                  
                  {selectedStation && (
                    <div className="pt-2 border-t border-border">
                      <div className="text-xs font-medium text-primary mb-1">Estación:</div>
                      <div className="text-sm text-primary">{selectedStation.name_english}</div>
                      <div className="text-xs text-muted-foreground mb-2">
                        ID: {selectedStation.station_id}
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-full h-7 text-xs"
                        onClick={() => {
                          setSelectedStation(null)
                        }}
                      >
                        ← Volver a estaciones
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Data Statistics */}
              {dataStats && (
                <Card className="chart-container card-hover">
                  <CardContent className="p-3">
                    <div className="text-xs font-medium text-card-foreground mb-2">Estadísticas de Datos:</div>
                    <div className="text-xs text-muted-foreground space-y-1">
                      <div>Total de registros: {dataStats.totalRecords}</div>
                      <div>Estaciones: {dataStats.stations}</div>
                      <div>Ciudades: {dataStats.cities}</div>
                      <div>
                        Período: {dataStats.dateRange.from.toLocaleDateString()} -{" "}
                        {dataStats.dateRange.to.toLocaleDateString()}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          )}
        </div>

        {/* Main Content */}
        <div className="flex-1 p-6 bg-background">
          <div className="mb-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-2xl font-bold text-foreground">Dashboard de Calidad del Aire</h2>
                <p className="text-muted-foreground">
                  {selectedStation
                    ? `Estación: ${selectedStation.name_english}`
                    : selectedDistrict
                    ? `Distrito: ${selectedDistrict.name_english} (Ciudad: ${selectedCity?.name_english})`
                    : selectedCity
                    ? `Ciudad: ${selectedCity.name_english} - Haz clic en un distrito para explorar`
                    : "Mapa de China con outliers de calidad del aire - Haz clic en una ciudad para explorar"}
                </p>
              </div>
              <div className="flex items-center gap-4">
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm text-muted-foreground">Actualizado: {new Date().toLocaleString()}</span>
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-xs text-muted-foreground flex items-center gap-1">
                    <input type="checkbox" onChange={(e) => highlightSync.setEnabled(e.target.checked)} />
                    Highlight global
                  </label>
                  <select
                    defaultValue="day"
                    onChange={(e) => highlightSync.setGranularity(e.target.value as any)}
                    className="text-xs border rounded px-1 py-0.5"
                  >
                    <option value="day">Días</option>
                    <option value="week">Semanas</option>
                    <option value="month">Meses</option>
                  </select>
                </div>
                <ThemeToggle />
              </div>
            </div>
          </div>

          {/* Main Layout: Two columns */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
            {/* LEFT COLUMN */}
            <div className="flex flex-col gap-6">
              <ResizableCard
                id="china-map"
                title="Mapa de Estaciones - China"
                icon={<MapPin className="h-5 w-5 text-indigo-600" />}
              >
                <ChinaHierarchicalMap
                  stations={stations}
                  cities={cities}
                  districts={districts}
                  data={timeFilteredData}
                  selectedCity={selectedCity}
                  selectedDistrict={selectedDistrict}
                  selectedStation={selectedStation}
                  onCitySelect={setSelectedCity}
                  onDistrictSelect={setSelectedDistrict}
                  onStationSelect={setSelectedStation}
                />
              </ResizableCard>

              <ResizableCard
                id="sparkbox-lite"
                title="Sparkbox"
                icon={<BarChart3 className="h-5 w-5 text-amber-600" />}
              >
                {(selectedStation || selectedDistrict || selectedCity) && filteredData.length > 0 ? (
                  <SparkboxLite data={filteredData} defaultMetric={selectedMetric as any} />
                ) : (
                  <div className="text-sm text-muted-foreground">Selecciona una ciudad/distrito/estación para ver datos</div>
                )}
              </ResizableCard>

              <ResizableCard
                id="missing-calendar"
                title="Heatmap de Datos Faltantes"
                icon={<Calendar className="h-5 w-5 text-emerald-600" />}
              >
                {(selectedStation || selectedDistrict || selectedCity) && filteredData.length > 0 ? (
                  <MissingValuesCalendar data={filteredData} />
                ) : (
                  <div className="text-sm text-muted-foreground">Selecciona una ciudad/distrito/estación para ver datos</div>
                )}
              </ResizableCard>
            </div>

            {/* RIGHT COLUMN */}
            <div className="flex flex-col gap-6">
              {/* Time Series Chart (top) */}
              <ResizableCard
                id="time-series"
                title="Serie Temporal Multivariable"
                icon={<TrendingUp className="h-5 w-5 text-purple-600" />}
              >
                {(selectedStation || selectedDistrict || selectedCity) && filteredData.length > 0 ? (
                  <EChartsTimeSeries
                    data={filteredData}
                    metrics={metrics}
                    timeScale={timeScale}
                    selectedTimeRange={selectedTimeRange}
                    advancedFilters={advancedFilters}
                    selectedStationName={selectedStation?.name_english || selectedDistrict?.name_english || selectedCity?.name_english}
                  />
                ) : (
                  <div className="text-sm text-muted-foreground">Selecciona una ciudad/distrito/estación para ver datos</div>
                )}
              </ResizableCard>

              <ResizableCard
                id="radial-series"
                title="Serie Temporal Multivariable Radial de Datos Faltantes"
                icon={<BarChart3 className="h-5 w-5 text-sky-600" />}
              >
                {(selectedStation || selectedDistrict || selectedCity) && filteredData.length > 0 ? (
                  <RadialSeriesEChart data={filteredData} metrics={metrics} />
                ) : (
                  <div className="text-sm text-muted-foreground">Selecciona una ciudad/distrito/estación para ver datos</div>
                )}
              </ResizableCard>
            </div>
          </div>

          {/* AdvancedAnalysisFilters eliminado según solicitud */}
        </div>
      </div>
    </div>
  )
}
