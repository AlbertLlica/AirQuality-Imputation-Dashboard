"use client"

import { useState, useEffect } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"

import { Input } from "@/components/ui/input"
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible"
import {
  ChevronDown,
  ChevronRight,
  Search,
  MapPin,
  Building2,
  Radio,
  Calendar,
  Clock,
  TrendingUp,
  BarChart3,
  PanelLeftClose,
  PanelLeftOpen,
  Filter,
  Loader2,
  AlertCircle,
} from "lucide-react"
import { ThemeToggle } from "@/components/theme-toggle"

import SparkboxChart from "@/components/visualizations/SparkboxChart"
import TimeSeriesChart from "@/components/visualizations/TimeSeriesChart"
import AdvancedAnalysisFilters, { type AnalysisFilters } from "@/components/AdvancedAnalysisFilters"
import { loadAirQualityData, getStationHierarchy, getDataStatistics } from "@/lib/dataLoader"
import type { AirQualityData, Station, City, District } from "@/types"

// Hierarchical search component
function CollapsibleHierarchicalSearch({
  stations,
  cities,
  districts,
  selectedStation,
  onStationSelect,
}: {
  stations: Station[]
  cities: City[]
  districts: District[]
  selectedStation: Station | null
  onStationSelect: (station: Station) => void
}) {
  const [searchTerm, setSearchTerm] = useState("")
  const [expandedCities, setExpandedCities] = useState<Set<string>>(new Set(["BeiJing"]))
  const [expandedDistricts, setExpandedDistricts] = useState<Set<string>>(new Set(["HaiDianQu"]))

  // Get station hierarchy
  const hierarchy = getStationHierarchy(stations, cities, districts)

  // Filter based on search term
  const filteredStations = searchTerm
    ? stations.filter(
        (station) =>
          station.name_english.toLowerCase().includes(searchTerm.toLowerCase()) ||
          station.name_chinese.toLowerCase().includes(searchTerm.toLowerCase()),
      )
    : stations

  const toggleCity = (city: string) => {
    const newExpanded = new Set(expandedCities)
    if (newExpanded.has(city)) {
      newExpanded.delete(city)
    } else {
      newExpanded.add(city)
    }
    setExpandedCities(newExpanded)
  }

  const toggleDistrict = (district: string) => {
    const newExpanded = new Set(expandedDistricts)
    if (newExpanded.has(district)) {
      newExpanded.delete(district)
    } else {
      newExpanded.add(district)
    }
    setExpandedDistricts(newExpanded)
  }

  if (searchTerm) {
    return (
      <div className="space-y-2">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground h-4 w-4" />
          <Input
            placeholder="Buscar estaciones..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-10 h-9 text-sm"
          />
        </div>
        <div className="space-y-1 max-h-96 overflow-y-auto">
          {filteredStations.map((station) => (
            <Button
              key={station.station_id}
              variant={selectedStation?.station_id === station.station_id ? "default" : "ghost"}
              className="w-full justify-start h-8 px-3 text-sm"
              onClick={() => onStationSelect(station)}
            >
              <Radio className="h-3 w-3 mr-2" />
              <span className="truncate">
                {station.name_english} - {station.name_chinese}
              </span>
            </Button>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4" />
        <Input
          placeholder="Buscar estaciones..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="pl-10 h-9 text-sm"
        />
      </div>

      <div className="space-y-1 max-h-96 overflow-y-auto">
        {Object.entries(hierarchy).map(([cityName, districts]) => (
          <div key={cityName}>
            <Button
              variant="ghost"
              className="w-full justify-start h-8 px-2 text-sm font-medium"
              onClick={() => toggleCity(cityName)}
            >
              {expandedCities.has(cityName) ? (
                <ChevronDown className="h-3 w-3 mr-1" />
              ) : (
                <ChevronRight className="h-3 w-3 mr-1" />
              )}
              <MapPin className="h-3 w-3 mr-2" />
              {cityName}
              <Badge variant="secondary" className="ml-auto h-5 px-1.5 text-xs">
                {Object.values(districts).flat().length}
              </Badge>
            </Button>

            <Collapsible open={expandedCities.has(cityName)}>
              <CollapsibleContent className="ml-4 space-y-1">
                {Object.entries(districts).map(([districtName, stationList]) => (
                  <div key={districtName}>
                    <Button
                      variant="ghost"
                      className="w-full justify-start h-7 px-2 text-xs"
                      onClick={() => toggleDistrict(districtName)}
                    >
                      {expandedDistricts.has(districtName) ? (
                        <ChevronDown className="h-3 w-3 mr-1" />
                      ) : (
                        <ChevronRight className="h-3 w-3 mr-1" />
                      )}
                      <Building2 className="h-3 w-3 mr-2" />
                      {districtName}
                      <Badge variant="outline" className="ml-auto h-4 px-1 text-xs">
                        {stationList.length}
                      </Badge>
                    </Button>

                    <Collapsible open={expandedDistricts.has(districtName)}>
                      <CollapsibleContent className="ml-4 space-y-1">
                        {stationList.map((station) => (
                          <Button
                            key={station.station_id}
                            variant={selectedStation?.station_id === station.station_id ? "default" : "ghost"}
                            className="w-full justify-start h-7 px-2 text-xs"
                            onClick={() => onStationSelect(station)}
                          >
                            <Radio className="h-3 w-3 mr-2" />
                            <span className="truncate">{station.name_english}</span>
                          </Button>
                        ))}
                      </CollapsibleContent>
                    </Collapsible>
                  </div>
                ))}
              </CollapsibleContent>
            </Collapsible>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function Dashboard() {
  const [data, setData] = useState<AirQualityData[]>([])
  const [stations, setStations] = useState<Station[]>([])
  const [cities, setCities] = useState<City[]>([])
  const [districts, setDistricts] = useState<District[]>([])
  const [selectedStation, setSelectedStation] = useState<Station | null>(null)
  const [selectedMetric] = useState("PM25_Concentration")
  const [timeRange] = useState("30d")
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

        // Set first station as default
        if (result.stations.length > 0) {
          setSelectedStation(result.stations[0])
        }

        setLoadingProgress("Datos cargados exitosamente")
        console.log("Dashboard: Datos cargados", {
          airQuality: result.airQuality.length,
          stations: result.stations.length,
          cities: result.cities.length,
          districts: result.districts.length,
        })
      } catch (err) {
        setError(err instanceof Error ? err.message : "Error loading data")
        console.error("Dashboard: Error cargando datos", err)
      } finally {
        setLoading(false)
      }
    }

    loadData()
  }, [])

  // Filter data by selected station
  const stationData = selectedStation ? data.filter((d) => d.station_id === selectedStation.station_id) : []

  // Get data statistics for current station
  const dataStats = stationData.length > 0 ? getDataStatistics(stationData) : null

  const handleTimeRangeSelect = (start: Date, end: Date) => {
    setSelectedTimeRange({ start, end })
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
              {/* Station Selection */}
              <Card className="chart-container card-hover">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm flex items-center gap-2">
                    <Filter className="h-4 w-4 text-muted-foreground" />
                    Selección de Estación
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <CollapsibleHierarchicalSearch
                    stations={stations}
                    cities={cities}
                    districts={districts}
                    selectedStation={selectedStation}
                    onStationSelect={setSelectedStation}
                  />
                </CardContent>
              </Card>

              {/* Current Selection */}
              {selectedStation && (
                <Card className="chart-container card-hover">
                  <CardContent className="p-3">
                    <div className="text-xs font-medium text-primary mb-1">Estación Actual:</div>
                    <div className="text-sm text-primary">{selectedStation.name_english}</div>
                    <div className="text-xs text-primary">{selectedStation.name_chinese}</div>
                    <div className="text-xs text-primary mt-1">ID: {selectedStation.station_id}</div>
                    <div className="text-xs text-primary">
                      Coordenadas: {selectedStation.latitude.toFixed(4)}, {selectedStation.longitude.toFixed(4)}
                    </div>
                  </CardContent>
                </Card>
              )}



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
                    ? `${selectedStation.name_english} - ${selectedStation.name_chinese}`
                    : "Selecciona una estación"}
                </p>
              </div>
              <div className="flex items-center gap-4">
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm text-muted-foreground">Actualizado: {new Date().toLocaleString()}</span>
                </div>
                <ThemeToggle />
              </div>
            </div>
          </div>

          {selectedStation && stationData.length > 0 ? (
            <>
              {/* Main Visualizations Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
                {/* Sparkbox Chart */}
                <Card className="lg:col-span-1 chart-container card-hover">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-lg flex items-center gap-2">
                      <BarChart3 className="h-5 w-5 text-orange-600" />
                      Sparkbox Visualization
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <SparkboxChart
                      data={stationData}
                      metric={selectedMetric}
                      timeRange={timeRange}
                      onTimeRangeSelect={handleTimeRangeSelect}
                      advancedFilters={advancedFilters}
                    />
                  </CardContent>
                </Card>

                {/* Time Series Chart */}
                <Card className="lg:col-span-1 chart-container card-hover">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-lg flex items-center gap-2">
                      <TrendingUp className="h-5 w-5 text-purple-600" />
                      Serie Temporal
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <TimeSeriesChart
                      data={stationData}
                      metrics={metrics}
                      timeScale={timeScale}
                      selectedTimeRange={selectedTimeRange}
                      advancedFilters={advancedFilters}
                    />
                  </CardContent>
                </Card>
              </div>

              {/* Análisis Avanzado y Filtros Interactivos */}
              <div className="mt-6">
                <AdvancedAnalysisFilters
                  onFiltersChange={handleAdvancedFiltersChange}
                  availableMetrics={metrics}
                  availableImputationMethods={["knn", "linear", "moving", "csdi", "pristi"]}
                />
              </div>
            </>
          ) : (
            <div className="flex items-center justify-center h-64 chart-container">
              <div className="text-center">
                <Radio className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
                <h3 className="text-lg font-medium text-card-foreground mb-2">
                  {selectedStation ? "No hay datos disponibles" : "Selecciona una estación"}
                </h3>
                <p className="text-muted-foreground">
                  {selectedStation
                    ? "No se encontraron datos para la estación seleccionada."
                    : "Selecciona una estación de monitoreo para ver los datos de calidad del aire."}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
