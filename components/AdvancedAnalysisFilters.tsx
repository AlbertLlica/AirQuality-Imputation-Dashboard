"use client"

import { useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"

import { Slider } from "@/components/ui/slider"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { ChevronDown, ChevronUp, Filter, Eye, EyeOff, AlertTriangle, Zap, Settings, Target, X } from "lucide-react"

export interface AnalysisFilters {
  showOutliers: boolean
  highlightMissing: boolean
  showInRange: boolean
  compareImputationMethods: string[]
  imputationDifferenceThreshold: number
  activeFilters: string[]
}

interface AdvancedAnalysisFiltersProps {
  onFiltersChange: (filters: AnalysisFilters) => void
  availableMetrics: string[]
  availableImputationMethods: string[]
}

export default function AdvancedAnalysisFilters({
  onFiltersChange,
  availableMetrics,
  availableImputationMethods,
}: AdvancedAnalysisFiltersProps) {
  const [isExpanded, setIsExpanded] = useState(false)
  const [filters, setFilters] = useState<AnalysisFilters>({
    showOutliers: false,
    highlightMissing: false,
    showInRange: false,
    compareImputationMethods: [],
    imputationDifferenceThreshold: 10,
    activeFilters: [],
  })

  const updateFilters = (newFilters: Partial<AnalysisFilters>) => {
    const updatedFilters = { ...filters, ...newFilters }
    setFilters(updatedFilters)
    // Usar setTimeout para evitar el error de setState durante render
    setTimeout(() => {
      onFiltersChange(updatedFilters)
    }, 0)
  }

  const toggleImputationMethodComparison = (method: string) => {
    const currentMethods = filters.compareImputationMethods
    const updatedMethods = currentMethods.includes(method)
      ? currentMethods.filter((m) => m !== method)
      : [...currentMethods, method]

    updateFilters({ compareImputationMethods: updatedMethods })
    
    // Actualizar filtros activos
    if (currentMethods.includes(method)) {
      removeActiveFilter(`Comparar: ${method.toUpperCase()}`)
    } else {
      addActiveFilter(`Comparar: ${method.toUpperCase()}`)
    }
  }

  const addActiveFilter = (filterName: string) => {
    if (!filters.activeFilters.includes(filterName)) {
      const updatedActiveFilters = [...filters.activeFilters, filterName]
      setFilters(prev => ({ ...prev, activeFilters: updatedActiveFilters }))
    }
  }

  const removeActiveFilter = (filterName: string) => {
    const updatedActiveFilters = filters.activeFilters.filter((f) => f !== filterName)
    setFilters(prev => ({ ...prev, activeFilters: updatedActiveFilters }))
  }

  const clearAllFilters = () => {
    updateFilters({
      showOutliers: false,
      highlightMissing: false,
      showInRange: false,
      compareImputationMethods: [],
      imputationDifferenceThreshold: 10,
      activeFilters: [],
    })
  }

  const getActiveFilterCount = () => {
    let count = 0
    if (filters.showOutliers) count++
    if (filters.highlightMissing) count++
    if (filters.showInRange) count++
    if (filters.compareImputationMethods.length > 0) count++
    return count
  }

  return (
    <Card className="w-full chart-container card-hover">
      <Collapsible open={isExpanded} onOpenChange={setIsExpanded}>
        <CollapsibleTrigger asChild>
          <CardHeader className="cursor-pointer hover:bg-accent transition-colors">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2">
                  <Settings className="h-5 w-5 text-blue-600" />
                  <CardTitle className="text-lg text-card-foreground">Análisis Avanzado y Filtros</CardTitle>
                </div>
                {getActiveFilterCount() > 0 && (
                  <Badge variant="secondary" className="bg-blue-100 dark:bg-blue-900 text-blue-800 dark:text-blue-200">
                    {getActiveFilterCount()} activos
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-2">
                {getActiveFilterCount() > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation()
                      clearAllFilters()
                    }}
                    className="h-8 px-2 text-xs"
                  >
                    Limpiar Todo
                  </Button>
                )}
                {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </div>
            </div>
          </CardHeader>
        </CollapsibleTrigger>

        <CollapsibleContent>
          <CardContent className="pt-0">
            {/* Active Filters Display */}
            {filters.activeFilters.length > 0 && (
              <div className="mb-6 p-3 bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg">
                <div className="flex items-center gap-2 mb-2">
                  <Filter className="h-4 w-4 text-blue-600" />
                  <span className="text-sm font-medium text-blue-900 dark:text-blue-200">Filtros Activos:</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {filters.activeFilters.map((filter) => (
                    <Badge key={filter} variant="secondary" className="bg-blue-100 dark:bg-blue-900 text-blue-800 dark:text-blue-200">
                      {filter}
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-4 w-4 p-0 ml-1 hover:bg-blue-200 dark:hover:bg-blue-800"
                        onClick={() => removeActiveFilter(filter)}
                      >
                        <X className="h-3 w-3" />
                      </Button>
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {/* Visualización y Detección */}
              <div className="space-y-4">
                <h4 className="text-sm font-semibold text-card-foreground flex items-center gap-2">
                  <Eye className="h-4 w-4 text-green-600" />
                  Visualización y Detección
                </h4>

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-orange-500" />
                      <label className="text-sm text-muted-foreground">Mostrar Outliers</label>
                    </div>
                    <Switch
                      checked={filters.showOutliers}
                      onCheckedChange={(checked) => {
                        updateFilters({ showOutliers: checked })
                        if (checked) addActiveFilter("Outliers")
                        else removeActiveFilter("Outliers")
                      }}
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <EyeOff className="h-4 w-4 text-red-500" />
                      <label className="text-sm text-muted-foreground">Resaltar Datos Faltantes</label>
                    </div>
                    <Switch
                      checked={filters.highlightMissing}
                      onCheckedChange={(checked) => {
                        updateFilters({ highlightMissing: checked })
                        if (checked) addActiveFilter("Datos Faltantes")
                        else removeActiveFilter("Datos Faltantes")
                      }}
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Target className="h-4 w-4 text-green-500" />
                      <label className="text-sm text-muted-foreground">Ver Rango</label>
                    </div>
                    <Switch
                      checked={filters.showInRange}
                      onCheckedChange={(checked) => {
                        updateFilters({ showInRange: checked })
                        if (checked) addActiveFilter("Ver Rango")
                        else removeActiveFilter("Ver Rango")
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Métodos de Imputación */}
              <div className="space-y-4">
                <h4 className="text-sm font-semibold text-card-foreground flex items-center gap-2">
                  <Settings className="h-4 w-4 text-blue-600" />
                  Métodos de Imputación
                </h4>

                <div className="space-y-3">
                  <div>
                    <label className="text-xs text-muted-foreground mb-2 block">Comparar Métodos</label>
                    <div className="space-y-2">
                      {availableImputationMethods.map((method) => (
                        <div key={method} className="flex items-center justify-between">
                          <label className="text-xs text-muted-foreground">{method.toUpperCase()}</label>
                          <Switch
                            checked={filters.compareImputationMethods.includes(method)}
                            onCheckedChange={() => toggleImputationMethodComparison(method)}
                            className="scale-75"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Configuración de Análisis */}
              <div className="space-y-4">
                <h4 className="text-sm font-semibold text-card-foreground flex items-center gap-2">
                  <Filter className="h-4 w-4 text-purple-600" />
                  Configuración de Análisis
                </h4>

                <div className="space-y-3">
                  <div>
                    <label className="text-xs text-muted-foreground mb-2 block">
                      Umbral de Diferencia de Imputación: {filters.imputationDifferenceThreshold}%
                    </label>
                    <Slider
                      value={[filters.imputationDifferenceThreshold]}
                      onValueChange={([value]) => updateFilters({ imputationDifferenceThreshold: value })}
                      max={50}
                      min={1}
                      step={1}
                      className="w-full"
                    />
                    <div className="flex justify-between text-xs text-muted-foreground mt-1">
                      <span>1%</span>
                      <span>50%</span>
                    </div>
                  </div>

                  <div className="p-3 bg-muted rounded-lg">
                    <div className="text-xs font-medium text-muted-foreground mb-2">Estadísticas de Filtros</div>
                    <div className="space-y-1 text-xs text-muted-foreground">
                      <div>Filtros activos: {getActiveFilterCount()}</div>
                      <div>Métodos comparados: {filters.compareImputationMethods.length}</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex justify-between items-center mt-6 pt-4 border-t border-border">
              <div className="text-sm text-muted-foreground">
                {getActiveFilterCount() > 0
                  ? `${getActiveFilterCount()} filtro${getActiveFilterCount() > 1 ? "s" : ""} aplicado${
                      getActiveFilterCount() > 1 ? "s" : ""
                    }`
                  : "Sin filtros aplicados"}
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={clearAllFilters} disabled={getActiveFilterCount() === 0}>
                  Limpiar Filtros
                </Button>
                <Button
                  variant="default"
                  size="sm"
                  onClick={() => setIsExpanded(false)}
                  className="bg-blue-600 hover:bg-blue-700"
                >
                  Aplicar Filtros
                </Button>
              </div>
            </div>
          </CardContent>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  )
}
