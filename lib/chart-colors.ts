import { useTheme } from "next-themes"

export const getChartColors = (isDark: boolean) => {
  if (isDark) {
    return {
      // Colores para modo oscuro
      background: '#1e1e1e',
      text: '#ffffff',
      grid: '#333333',
      axis: '#666666',
      series: [
        '#3b82f6', // Azul
        '#10b981', // Verde
        '#f59e0b', // Amarillo
        '#ef4444', // Rojo
        '#8b5cf6', // Púrpura
        '#06b6d4', // Cian
      ],
      sparkbox: {
        background: '#1e1e1e',
        text: '#ffffff',
        range: 'rgba(59, 130, 246, 0.2)',
        quartiles: 'rgba(59, 130, 246, 0.4)',
        median: '#3b82f6',
        data: '#ffffff',
      }
    }
  } else {
    return {
      // Colores para modo claro
      background: '#ffffff',
      text: '#000000',
      grid: '#e5e7eb',
      axis: '#6b7280',
      series: [
        '#2563eb', // Azul
        '#059669', // Verde
        '#d97706', // Amarillo
        '#dc2626', // Rojo
        '#7c3aed', // Púrpura
        '#0891b2', // Cian
      ],
      sparkbox: {
        background: '#ffffff',
        text: '#000000',
        range: 'rgba(37, 99, 235, 0.2)',
        quartiles: 'rgba(37, 99, 235, 0.4)',
        median: '#2563eb',
        data: '#000000',
      }
    }
  }
}

export const useChartColors = () => {
  const { theme, resolvedTheme } = useTheme()
  return getChartColors(resolvedTheme === 'dark')
}

export const METRIC_COLORS: Record<string, string> = {
  AQI: '#2563eb',
  PM25_Concentration: '#dc2626',
  PM10_Concentration: '#ea580c',
  NO2_Concentration: '#ca8a04',
  CO_Concentration: '#16a34a',
  O3_Concentration: '#2563eb',
  SO2_Concentration: '#7c3aed',
}

export const getMetricColor = (metricKey: string) => METRIC_COLORS[metricKey] || '#6b7280'