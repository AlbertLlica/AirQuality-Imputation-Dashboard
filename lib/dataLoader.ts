import * as d3 from "d3"
import type { AirQualityData, City, Station, District } from "@/types"

export async function loadAirQualityData() {
  try {
    console.log("Cargando datos desde archivos CSV...")

    // Cargar todos los archivos CSV
    const [airQualityRaw, stationsRaw, citiesRaw, districtsRaw] = await Promise.all([
      d3.csv("/data/airquality.csv"),
      d3.csv("/data/station.csv"),
      d3.csv("/data/city.csv"),
      d3.csv("/data/district.csv"),
    ])

    console.log("Archivos CSV cargados:", {
      airQuality: airQualityRaw.length,
      stations: stationsRaw.length,
      cities: citiesRaw.length,
      districts: districtsRaw.length,
    })

    // Procesar ciudades
    const cities: City[] = []
    citiesRaw.forEach((d) => {
      if (d.city_id && d.name_english) {
        cities.push({
          city_id: +d.city_id,
          name_english: d.name_english,
          name_chinese: d.name_chinese || d.name_english,
          latitude: d.latitude ? +d.latitude : 0,
          longitude: d.longitude ? +d.longitude : 0,
          cluster_id: d.cluster_id || "1",
          GID_1: d.GID_1 || `CHN.${d.city_id}_1`,
        })
      }
    })

    // Procesar distritos
    const districts: District[] = []
    districtsRaw.forEach((d) => {
      if (d.district_id && d.city_id && d.name_english) {
        districts.push({
          district_id: +d.district_id,
          city_id: +d.city_id,
          name_english: d.name_english,
          name_chinese: d.name_chinese || d.name_english,
        })
      }
    })

    // Procesar estaciones
    const stations: Station[] = []
    stationsRaw.forEach((d) => {
      if (d.station_id && d.name_english && d.district_id) {
        stations.push({
          station_id: +d.station_id,
          name_english: d.name_english,
          name_chinese: d.name_chinese || d.name_english,
          latitude: d.latitude ? +d.latitude : 0,
          longitude: d.longitude ? +d.longitude : 0,
          district_id: +d.district_id,
        })
      }
    })

    // Procesar datos de calidad del aire
    const airQuality: AirQualityData[] = []
    const parseTime = d3.timeParse("%Y-%m-%d %H:%M:%S") || d3.timeParse("%Y-%m-%d")

    airQualityRaw.forEach((d, index) => {
      // Mostrar progreso cada 10000 registros
      if (index % 10000 === 0) {
        console.log(`Procesando registro ${index}/${airQualityRaw.length}`)
      }

      if (!d.time || !d.station_id) return

      // Intentar parsear la fecha con diferentes formatos
      let time = parseTime(d.time)
      if (!time) {
        // Intentar otros formatos comunes
        const altParsers = [
          d3.timeParse("%Y/%m/%d %H:%M:%S"),
          d3.timeParse("%Y/%m/%d"),
          d3.timeParse("%m/%d/%Y %H:%M:%S"),
          d3.timeParse("%m/%d/%Y"),
        ]
        for (const parser of altParsers) {
          time = parser(d.time)
          if (time) break
        }
      }

      if (!time) {
        console.warn(`No se pudo parsear la fecha: ${d.time}`)
        return
      }

      const stationId = +d.station_id
      const station = stations.find((s) => s.station_id === stationId)
      if (!station) {
        console.warn(`Estación no encontrada: ${stationId}`)
        return
      }

      const district = districts.find((dist) => dist.district_id === station.district_id)
      if (!district) {
        console.warn(`Distrito no encontrado: ${station.district_id}`)
        return
      }

      const city = cities.find((c) => c.city_id === district.city_id)
      if (!city) {
        console.warn(`Ciudad no encontrada: ${district.city_id}`)
        return
      }

      // Función helper para parsear números
      const parseNumber = (value: string | undefined): number => {
        if (!value || value === "" || value === "null" || value === "undefined") {
          return Number.NaN
        }
        const num = +value
        return isNaN(num) ? Number.NaN : num
      }

      airQuality.push({
        time,
        station_id: stationId,
        station_name: station.name_english,
        city_id: city.city_id,
        city_name: city.name_english,
        district_id: district.district_id,
        district_name: district.name_english,
        PM25_Concentration: parseNumber(d.PM25_Concentration || d.PM2_5_Concentration || d.pm25),
        PM10_Concentration: parseNumber(d.PM10_Concentration || d.pm10),
        NO2_Concentration: parseNumber(d.NO2_Concentration || d.no2),
        CO_Concentration: parseNumber(d.CO_Concentration || d.co),
        O3_Concentration: parseNumber(d.O3_Concentration || d.o3),
        SO2_Concentration: parseNumber(d.SO2_Concentration || d.so2),
        latitude: station.latitude,
        longitude: station.longitude,
        cluster_id: city.cluster_id,
      })
    })

    console.log("Datos procesados exitosamente:", {
      airQuality: airQuality.length,
      stations: stations.length,
      cities: cities.length,
      districts: districts.length,
      dateRange:
        airQuality.length > 0
          ? {
              from: d3.min(airQuality, (d) => d.time),
              to: d3.max(airQuality, (d) => d.time),
            }
          : null,
    })

    // Validar que tenemos datos
    if (cities.length === 0) {
      throw new Error("No se encontraron ciudades válidas en city.csv")
    }
    if (stations.length === 0) {
      throw new Error("No se encontraron estaciones válidas en station.csv")
    }
    if (airQuality.length === 0) {
      throw new Error("No se encontraron datos de calidad del aire válidos en airquality.csv")
    }

    return {
      airQuality,
      stations,
      cities,
      districts,
    }
  } catch (error) {
    console.error("Error detallado cargando datos:", error)
    // Proporcionar información más específica del error
    if (error instanceof TypeError && error.message.includes("Failed to fetch")) {
      throw new Error(`No se pudieron cargar los archivos CSV. Verifica que existan en /public/data/:
        - /public/data/airquality.csv
        - /public/data/station.csv  
        - /public/data/city.csv
        - /public/data/district.csv`)
    }
    throw new Error(`Error procesando datos: ${error instanceof Error ? error.message : "Error desconocido"}`)
  }
}

// Función helper para obtener estadísticas de los datos
export function getDataStatistics(data: AirQualityData[]) {
  if (data.length === 0) return null

  const metrics = [
    "PM25_Concentration",
    "PM10_Concentration",
    "NO2_Concentration",
    "CO_Concentration",
    "O3_Concentration",
    "SO2_Concentration",
  ] as const

  const stats = metrics.reduce(
    (acc, metric) => {
      const values = data.map((d) => d[metric]).filter((v) => !isNaN(v))
      if (values.length > 0) {
        // Use more efficient calculations for large datasets
        values.sort((a, b) => a - b)
        const min = values[0]
        const max = values[values.length - 1]
        const sum = values.reduce((s, v) => s + v, 0)
        const mean = sum / values.length
        const median =
          values.length % 2 === 0
            ? (values[values.length / 2 - 1] + values[values.length / 2]) / 2
            : values[Math.floor(values.length / 2)]

        acc[metric] = {
          count: values.length,
          min,
          max,
          mean,
          median,
        }
      }
      return acc
    },
    {} as Record<string, any>,
  )

  // Efficient date range calculation
  let minTime = data[0].time
  let maxTime = data[0].time
  for (const item of data) {
    if (item.time < minTime) minTime = item.time
    if (item.time > maxTime) maxTime = item.time
  }

  // Efficient unique counts
  const uniqueStations = new Set()
  const uniqueCities = new Set()
  for (const item of data) {
    uniqueStations.add(item.station_id)
    uniqueCities.add(item.city_id)
  }

  return {
    totalRecords: data.length,
    dateRange: {
      from: minTime,
      to: maxTime,
    },
    stations: uniqueStations.size,
    cities: uniqueCities.size,
    metrics: stats,
  }
}

// Helper function to get station hierarchy
export function getStationHierarchy(stations: Station[], cities: City[], districts: District[]) {
  const hierarchy: Record<string, Record<string, Station[]>> = {}

  stations.forEach((station) => {
    const district = districts.find((d) => d.district_id === station.district_id)
    const city = cities.find((c) => c.city_id === district?.city_id)

    if (city && district) {
      const cityName = city.name_english || city.name_chinese
      const districtName = district.name_english || district.name_chinese

      if (!hierarchy[cityName]) {
        hierarchy[cityName] = {}
      }
      if (!hierarchy[cityName][districtName]) {
        hierarchy[cityName][districtName] = []
      }
      hierarchy[cityName][districtName].push(station)
    }
  })

  return hierarchy
}
