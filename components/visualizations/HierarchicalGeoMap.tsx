"use client"

import { useRef, useEffect, useMemo, useState } from "react"
import * as echarts from "echarts"
import { getMetricColor } from "@/lib/chart-colors"
import type { AirQualityData, Station, City, District } from "@/types"

interface GeoMapViewProps {
  stations: Station[]
  cities: City[]
  districts: District[]
  data: AirQualityData[]
  selectedCity: City | null
  selectedDistrict: District | null
  selectedStation: Station | null
  onCitySelect: (city: City | null) => void
  onDistrictSelect: (district: District | null) => void
  onStationSelect: (station: Station | null) => void
}

const CITY_TO_PROVINCE_CODE: Record<string | number, string> = {
  1: "11",
  6: "12",
  4: "44",
  9: "44",
}

const NAME_TO_PROVINCE_CODE: Array<{ test: (n: string) => boolean; code: string }> = [
  { test: n => n.includes("beijing") || n.includes("北京市"), code: "11" },
  { test: n => n.includes("tianjin") || n.includes("天津"), code: "12" },
  { test: n => n.includes("shanghai") || n.includes("上海"), code: "31" },
  { test: n => n.includes("chongqing") || n.includes("重庆"), code: "50" },
  // Hong Kong SAR (81) – algunos datasets usan "XiangGang" o "Hong Kong"
  { test: n => n.includes("xianggang") || n.includes("hong kong") || n.includes("香港"), code: "81" },
  // Shandong (37)
  { test: n => n.includes("shandong") || n.includes("山东"), code: "37" },
  { test: n => n.includes("dongying") || n.includes("东营"), code: "37" },
  { test: n => n.includes("kaifaqu") || n.includes("开发区"), code: "37" },
  { test: n => n.includes("qingdao") || n.includes("青岛"), code: "37" },
  { test: n => n.includes("weifang") || n.includes("潍坊"), code: "37" },
  { test: n => n.includes("yantai") || n.includes("烟台"), code: "37" },
  { test: n => n.includes("zibo") || n.includes("淄博"), code: "37" },
  { test: n => n.includes("linyi") || n.includes("临沂"), code: "37" },
  { test: n => n.includes("taian") || n.includes("泰安"), code: "37" },
  { test: n => n.includes("jining") || n.includes("济宁"), code: "37" },
  { test: n => n.includes("rizhao") || n.includes("日照"), code: "37" },
  { test: n => n.includes("dezhou") || n.includes("德州"), code: "37" },
  { test: n => n.includes("liaocheng") || n.includes("聊城"), code: "37" },
  { test: n => n.includes("binzhou") || n.includes("滨州"), code: "37" },
  { test: n => n.includes("heze") || n.includes("菏泽"), code: "37" },
  { test: n => n.includes("guangzhou") || n.includes("广州"), code: "44" },
  { test: n => n.includes("shenzhen") || n.includes("深圳"), code: "44" },
  { test: n => n.includes("foshan") || n.includes("佛山"), code: "44" },
  { test: n => n.includes("dongguan") || n.includes("东莞"), code: "44" },
  { test: n => n.includes("zhongshan") || n.includes("中山"), code: "44" },
  { test: n => n.includes("zhuhai") || n.includes("珠海"), code: "44" },
  { test: n => n.includes("jiangmen") || n.includes("江门"), code: "44" },
  { test: n => n.includes("zhanjiang") || n.includes("湛江"), code: "44" },
  { test: n => n.includes("maoming") || n.includes("茂名"), code: "44" },
  { test: n => n.includes("huizhou") || n.includes("惠州"), code: "44" },
]

// Best-effort list of province codes to preload from /public/geojson/geometryProvince
// Includes all mainland province-level codes commonly used (may be a superset of available files)
const PROVINCE_CODES = [
  "11","12","13","14","15",
  "21","22","23",
  "31","32","33","34","35","36","37",
  "41","42","43","44","45","46",
  "50","51","52","53","54",
  "61","62","63","64","65",
  // SARs commonly mapped
  "81"
]

const resolveProvinceCode = (selectedCity: City | null): { code: string; mapName: string; url: string } => {
  if (!selectedCity) {
    return { code: "100000", mapName: "china", url: "https://geo.datav.aliyun.com/areas_v3/bound/100000_full.json" }
  }
  const defaultCode = "44"
  let code = defaultCode
  const byId = CITY_TO_PROVINCE_CODE[selectedCity.city_id]
  if (byId) code = byId
  else if (selectedCity.name_english) {
    const name = selectedCity.name_english.toLowerCase()
    const found = NAME_TO_PROVINCE_CODE.find(x => x.test(name))
    if (found) code = found.code
  } else if (selectedCity.name_chinese) {
    const name = (selectedCity.name_chinese as any)?.toLowerCase?.() || selectedCity.name_chinese
    const found = NAME_TO_PROVINCE_CODE.find(x => x.test(String(name)))
    if (found) code = found.code
  }
  const mapName = `province_${code}`
  const url = `/geojson/geometryProvince/${code}.json`
  return { code, mapName, url }
}

export default function HierarchicalGeoMap({
  stations,
  cities,
  districts,
  data,
  selectedCity,
  selectedDistrict,
  selectedStation,
  onCitySelect,
  onDistrictSelect,
  onStationSelect,
}: GeoMapViewProps) {
  const chartRef = useRef<HTMLDivElement>(null)
  const chartInstanceRef = useRef<echarts.ECharts | null>(null)
  const geoCacheRef = useRef<Record<string, any>>({})
  const [showMissingSimilarity, setShowMissingSimilarity] = useState(false)
  const [similarityTolerance, setSimilarityTolerance] = useState(0)

  const metrics = useMemo(
    () => [
      "PM25_Concentration",
      "PM10_Concentration",
      "NO2_Concentration",
      "CO_Concentration",
      "O3_Concentration",
      "SO2_Concentration",
    ] as Array<keyof AirQualityData>,
    [],
  )

  // Colores fijos por métrica para las aristas de similitud
  const METRIC_EDGE_COLORS: Record<string, string> = {
    PM25_Concentration: "#ff0000", // rojo
    PM10_Concentration: "#ff7e00", // naranja
    NO2_Concentration: "#E1AD01",  // mostaza
    CO_Concentration:  "#00e400",  // verde
    O3_Concentration:  "#1f77b4",  // azul
    SO2_Concentration: "#8f3f97",  // morado
  }

  const filteredData = useMemo(() => data, [data])

  const computeMissingPerc = (subset: AirQualityData[]) => {
    const total = subset.length || 1
    const res: Record<string, number> = {}
    for (const m of metrics) {
      let missing = 0
      for (let i = 0; i < subset.length; i++) {
        const v = subset[i][m] as number
        if (isNaN(v)) missing++
      }
      res[m as string] = +((missing * 100) / total).toFixed(1)
    }
    return res
  }

  const computeAvgMetric = (subset: AirQualityData[]): Record<string, number> => {
    const res: Record<string, number> = {}
    for (const m of metrics) {
      let sum = 0
      let cnt = 0
      for (let i = 0; i < subset.length; i++) {
        const v = subset[i][m] as number
        if (!isNaN(v) && v !== null && v !== undefined) {
          sum += v
          cnt++
        }
      }
      res[m as string] = cnt > 0 ? +(sum / cnt).toFixed(2) : NaN
    }
    return res
  }

  const aqiColor = (value: number) => {
    if (!isFinite(value)) return "#9ca3af"
    const stops = [
      { v: 0, c: "#00e400" },
      { v: 50, c: "#7ff000" },
      { v: 100, c: "#ffff00" },
      { v: 150, c: "#ff7e00" },
      { v: 200, c: "#ff0000" },
      { v: 300, c: "#8f3f97" },
      { v: 500, c: "#7e0023" },
    ]
    let i = 0
    while (i < stops.length && value > stops[i].v) i++
    return stops[Math.min(i, stops.length - 1)].c
  }

  const cityAgg = useMemo(() => {
    const grouped: Record<number, AirQualityData[]> = {}
    for (const row of filteredData) {
      if (!grouped[row.city_id]) grouped[row.city_id] = []
      grouped[row.city_id].push(row)
    }
    // Pre-index stations by id for fast lookup
    const stationById = new Map<number, Station>()
    for (const s of stations) stationById.set(s.station_id, s)

    const out: Array<{ c: City; lat: number; lon: number; miss: Record<string, number>; avg: Record<string, number> }> = []
    for (const cidStr of Object.keys(grouped)) {
      const cid = +cidStr
      const city = cities.find(c => c.city_id === cid)
      if (!city) continue
      let lat = city.latitude
      let lon = city.longitude
      const coordsInvalid = !isFinite(lat) || !isFinite(lon) || (lat === 0 && lon === 0)
      if (coordsInvalid) {
        // Fallback: centroid from stations used in this city's data
        const stationIds = new Set<number>()
        for (const r of grouped[cid]) stationIds.add(r.station_id)
        let sumLat = 0, sumLon = 0, count = 0
        for (const sid of stationIds) {
          const s = stationById.get(sid)
          if (s && isFinite(s.latitude) && isFinite(s.longitude) && (s.latitude !== 0 || s.longitude !== 0)) {
            sumLat += s.latitude
            sumLon += s.longitude
            count++
          }
        }
        if (count > 0) {
          lat = sumLat / count
          lon = sumLon / count
        }
      }
      out.push({ c: city, lat, lon, miss: computeMissingPerc(grouped[cid]), avg: computeAvgMetric(grouped[cid]) })
    }
    return out
  }, [filteredData, cities, stations])

  const districtAggByCity = useMemo(() => {
    const result: Record<number, Array<{ d: District; lat: number; lon: number; miss: Record<string, number>; avg: Record<string, number> }>> = {}
    const groupedByDistrict: Record<number, AirQualityData[]> = {}
    for (const row of filteredData) {
      if (!groupedByDistrict[row.district_id]) groupedByDistrict[row.district_id] = []
      groupedByDistrict[row.district_id].push(row)
    }
    const stationsByDistrict = new Map<number, Station[]>()
    for (const s of stations) {
      if (!stationsByDistrict.has(s.district_id)) stationsByDistrict.set(s.district_id, [])
      stationsByDistrict.get(s.district_id)!.push(s)
    }
    for (const d of districts) {
      const list = stationsByDistrict.get(d.district_id) || []
      const lat = list.length ? list.reduce((a, b) => a + b.latitude, 0) / list.length : 0
      const lon = list.length ? list.reduce((a, b) => a + b.longitude, 0) / list.length : 0
      const subset = groupedByDistrict[d.district_id] || []
      const miss = computeMissingPerc(subset)
      const avg = computeAvgMetric(subset)
      if (!result[d.city_id]) result[d.city_id] = []
      result[d.city_id].push({ d, lat, lon, miss, avg })
    }
    return result
  }, [filteredData, stations, districts])

  const stationAggByDistrict = useMemo(() => {
    const result: Record<number, Array<{ s: Station; lat: number; lon: number; miss: Record<string, number>; avg: Record<string, number> }>> = {}
    const groupedByStation: Record<number, AirQualityData[]> = {}
    for (const row of filteredData) {
      if (!groupedByStation[row.station_id]) groupedByStation[row.station_id] = []
      groupedByStation[row.station_id].push(row)
    }
    for (const s of stations) {
      const subset = groupedByStation[s.station_id] || []
      const miss = computeMissingPerc(subset)
      const avg = computeAvgMetric(subset)
      if (!result[s.district_id]) result[s.district_id] = []
      result[s.district_id].push({ s, lat: s.latitude, lon: s.longitude, miss, avg })
    }
    return result
  }, [filteredData, stations])

  // Preload local province geojsons on mount (best-effort)
  useEffect(() => {
    let cancelled = false
    const preload = async () => {
      await Promise.all(
        PROVINCE_CODES.map(async (code) => {
          const mapName = `province_${code}`
          if (geoCacheRef.current[mapName]) return
          const url = `/geojson/geometryProvince/${code}.json`
          try {
            const res = await fetch(url)
            if (!res.ok) return
            const j = await res.json()
            if (cancelled) return
            geoCacheRef.current[mapName] = j
            try { echarts.registerMap(mapName, j) } catch {}
          } catch {
            // ignore missing files
          }
        })
      )
    }
    preload()
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (!chartRef.current) return
    if (!chartInstanceRef.current) {
      chartInstanceRef.current = echarts.init(chartRef.current)
    }
  }, [])

  useEffect(() => {
    const chart = chartInstanceRef.current
    if (!chart) return

    const { mapName, url } = resolveProvinceCode(selectedCity)

    const render = (geoJson: any) => {
      try { echarts.registerMap(mapName, geoJson) } catch {}

      const series: echarts.SeriesOption[] = []
      const legend = metrics.map(m => (m as string).replace("_Concentration", ""))

      const totalMissing = (miss: Record<string, number>) =>
        metrics.reduce((s, m) => s + (Number.isFinite(miss[m as string]) ? miss[m as string] : 0), 0)

      const toPie = (name: string, center: [number, number], dataMap: Record<string, number>, radius: number): echarts.SeriesOption => {
        // Skip invalid centers
        if (!Array.isArray(center) || !isFinite(center[0]) || !isFinite(center[1])) {
          // Return a silent, empty series (will not be added by caller if we guard there)
          return { type: "pie", silent: true, data: [] }
        }
        const data = metrics.map((m) => ({
          name: (m as string).replace("_Concentration", ""),
          value: Number.isFinite(dataMap[m as string]) ? dataMap[m as string] : 0,
        }))
        const sum = data.reduce((s, d) => s + (Number.isFinite(d.value) ? d.value : 0), 0)
        const safeData = sum > 0 ? data : [{ name: "Sin datos", value: 1 }]
        return {
          type: "pie",
          coordinateSystem: "geo",
          name,
          radius,
          center,
          selectedMode: false,
          hoverAnimation: false,
          stillShowZeroSum: true,
          minAngle: 0.1,
          label: { show: false },
          labelLine: { show: false },
          color: metrics.map((m) => getMetricColor(m as string)),
          tooltip: {
            formatter: (p: any) =>
              p.name === "Sin datos"
                ? `${name}<br/>Sin datos`
                : `${name}<br/>${p.name}: ${p.value}% faltantes`,
          },
          data: safeData,
        } as echarts.SeriesOption
      }

      let clickIndexMap: Array<{ type: "city" | "district" | "station"; id: number }> = []

      const minRadius = 10
      const maxRadius = 26

      const buildRadiusScaler = (values: number[]) => {
        const finiteVals = values.filter(v => Number.isFinite(v))
        if (!finiteVals.length) return () => (minRadius + maxRadius) / 2
        const minV = Math.min(...finiteVals)
        const maxV = Math.max(...finiteVals)
        if (minV === maxV) return () => (minRadius + maxRadius) / 2
        return (v: number) => {
          if (!Number.isFinite(v)) return minRadius
          const norm = (v - minV) / (maxV - minV)
          return +(minRadius + norm * (maxRadius - minRadius)).toFixed(2)
        }
      }

      if (!selectedCity) {
        const list = cityAgg
        const totals = list.map(it => totalMissing(it.miss))
        const scale = buildRadiusScaler(totals)
        for (let i = 0; i < list.length; i++) {
          const it = list[i]
          if (isFinite(it.lon) && isFinite(it.lat) && (it.lon !== 0 || it.lat !== 0)) {
            clickIndexMap.push({ type: "city", id: it.c.city_id })
            series.push(toPie(it.c.name_english, [it.lon, it.lat], it.miss, scale(totals[i])))
          }
        }
      } else if (!selectedDistrict) {
        const list = districtAggByCity[selectedCity.city_id] || []
        const totals = list.map(it => totalMissing(it.miss))
        const scale = buildRadiusScaler(totals)
        for (let i = 0; i < list.length; i++) {
          const it = list[i]
          if (isFinite(it.lon) && isFinite(it.lat) && (it.lon !== 0 || it.lat !== 0)) {
            clickIndexMap.push({ type: "district", id: it.d.district_id })
            series.push(toPie(it.d.name_english, [it.lon, it.lat], it.miss, scale(totals[i])))
          }
        }
      } else {
        const list = stationAggByDistrict[selectedDistrict.district_id] || []
        const totals = list.map(it => totalMissing(it.miss))
        const scale = buildRadiusScaler(totals)
        for (let i = 0; i < list.length; i++) {
          const it = list[i]
          if (isFinite(it.lon) && isFinite(it.lat) && (it.lon !== 0 || it.lat !== 0)) {
            clickIndexMap.push({ type: "station", id: it.s.station_id })
            series.push(toPie(it.s.name_english, [it.lon, it.lat], it.miss, scale(totals[i])))
          }
        }
      }

      if (showMissingSimilarity && selectedDistrict) {
        const list = stationAggByDistrict[selectedDistrict.district_id] || []
        const lines: any[] = []
        // Para cada métrica, conectamos estaciones cuyos % de faltantes enteros difieren en <= tolerancia
        for (const m of metrics) {
          const arr = list
            .map(it => {
              const val = it.miss[m as string]
              if (!Number.isFinite(val)) return null
              if (!isFinite(it.lat) || !isFinite(it.lon) || (it.lat === 0 && it.lon === 0)) return null
              const avg = it.avg[m as string]
              return { id: it.s.station_id, lat: it.lat, lon: it.lon, iv: Math.round(Number(val)), av: avg }
            })
            .filter(Boolean) as Array<{ id: number; lat: number; lon: number; iv: number; av: number }>

          for (let i = 0; i < arr.length; i++) {
            for (let j = i + 1; j < arr.length; j++) {
              if (Math.abs(arr[i].iv - arr[j].iv) <= similarityTolerance) {
                const color = METRIC_EDGE_COLORS[m as string] || getMetricColor(m as string)
                lines.push({
                  coords: [
                    [arr[i].lon, arr[i].lat],
                    [arr[j].lon, arr[j].lat],
                  ],
                  lineStyle: { color, width: 1.5, opacity: 0.85 },
                })
              }
            }
          }
        }
        if (lines.length) {
          series.unshift({
            type: "lines",
            coordinateSystem: "geo",
            zlevel: 1,
            silent: true,
            blendMode: "lighter",
            effect: { show: false },
            lineStyle: { width: 2, opacity: 0.95 },
            data: lines,
          } as echarts.SeriesOption)
        }
      }

      let center: [number, number] | undefined
      let zoom: number | undefined
      if (selectedCity && !selectedDistrict) {
        center = [selectedCity.longitude, selectedCity.latitude]
        zoom = 3
      } else if (selectedDistrict) {
        const st = stationAggByDistrict[selectedDistrict.district_id] || []
        if (st.length) {
          const lat = st.reduce((a, b) => a + b.lat, 0) / st.length
          const lon = st.reduce((a, b) => a + b.lon, 0) / st.length
          center = [lon, lat]
          zoom = 5
        }
      }

      chart.off("click")
      chart.on("click", (params: any) => {
        if (params.seriesType !== "pie") return
        const idx = params.seriesIndex
        const meta = clickIndexMap[idx]
        if (!meta) return
        if (meta.type === "city") {
          const c = cities.find(x => x.city_id === meta.id)
          if (c) onCitySelect(c)
        } else if (meta.type === "district") {
          const d = districts.find(x => x.district_id === meta.id)
          if (d) onDistrictSelect(d)
        } else {
          const s = stations.find(x => x.station_id === meta.id)
          if (s) onStationSelect(s)
        }
      })

      const option: echarts.EChartsOption = {
        geo: {
          map: mapName,
          roam: true,
          zoom: zoom ?? 1,
          center: center,
          label: { show: false },
          itemStyle: { areaColor: "#f0f0f0", borderColor: "#999" },
          emphasis: { itemStyle: { areaColor: "#e0eaff" } },
        },
        legend: { data: legend, bottom: "0%", textStyle: { fontSize: 10 } },
        tooltip: { trigger: "item" },
        series,
      }

      if (series.length === 0) {
        option.graphic = [{
          type: "text",
          left: "center",
          top: "middle",
          style: { text: "Sin datos para esta selección", fill: "#888", fontSize: 14 },
          silent: true,
        }]
      }

      chart.setOption(option, { notMerge: true, lazyUpdate: true })
    }

    const cacheKey = mapName
    const loadChinaFallback = () => {
      const chinaKey = "china"
      const chinaUrl = "https://geo.datav.aliyun.com/areas_v3/bound/100000_full.json"
      if (geoCacheRef.current[chinaKey]) {
        render(geoCacheRef.current[chinaKey])
        return
      }
      fetch(chinaUrl)
        .then(r => r.json())
        .then(j => {
          geoCacheRef.current[chinaKey] = j
          try { echarts.registerMap(chinaKey, j) } catch {}
          render(j)
        })
        .catch(err => {
          console.error("Error loading fallback china map:", err)
        })
    }

    if (geoCacheRef.current[cacheKey]) {
      render(geoCacheRef.current[cacheKey])
    } else {
      fetch(url)
        .then(r => r.json())
        .then(j => {
          geoCacheRef.current[cacheKey] = j
          render(j)
        })
        .catch(err => {
          console.error("Error loading local map:", err)
          // Fallback gracefully to national map so the view no desaparece
          loadChinaFallback()
        })
    }

    let raf = 0
    const handleResize = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => chart.resize())
    }
    window.addEventListener("resize", handleResize)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener("resize", handleResize)
    }
  }, [selectedCity, selectedDistrict, cities, districts, stations, cityAgg, districtAggByCity, stationAggByDistrict, showMissingSimilarity, similarityTolerance])

  useEffect(() => {
    return () => {
      if (chartInstanceRef.current) {
        chartInstanceRef.current.dispose()
        chartInstanceRef.current = null
      }
    }
  }, [])

  const handleShowCities = () => {
    onCitySelect(null)
    onDistrictSelect(null)
    onStationSelect(null)
  }
  const handleShowDistricts = () => {
    if (!selectedCity) return
    onDistrictSelect(null)
    onStationSelect(null)
  }
  const handleShowStations = () => {
    if (!selectedDistrict) return
    onStationSelect(null)
  }

  return (
    <div style={{ position: "relative", width: "100%", height: "600px" }}>
      <div ref={chartRef} style={{ width: "100%", height: "100%" }} />
      <div style={{ position: "absolute", top: 8, right: 8, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button
          onClick={handleShowCities}
          style={{ padding: "6px 10px", fontSize: 12, background: "#fff", border: "1px solid #ddd", borderRadius: 6, cursor: "pointer" }}
        >
          Ver Ciudades
        </button>
        <button
          onClick={handleShowDistricts}
          disabled={!selectedCity}
          style={{ padding: "6px 10px", fontSize: 12, background: !selectedCity ? "#f3f4f6" : "#fff", color: !selectedCity ? "#9ca3af" : "#000", border: "1px solid #ddd", borderRadius: 6, cursor: !selectedCity ? "not-allowed" : "pointer" }}>
          Ver Distritos
        </button>
        <button
          onClick={handleShowStations}
          disabled={!selectedDistrict}
          style={{ padding: "6px 10px", fontSize: 12, background: !selectedDistrict ? "#f3f4f6" : "#fff", color: !selectedDistrict ? "#9ca3af" : "#000", border: "1px solid #ddd", borderRadius: 6, cursor: !selectedDistrict ? "not-allowed" : "pointer" }}
        >
          Ver Estaciones
        </button>

        <div style={{ display: "flex", gap: 8, alignItems: "center", background: "#fff", border: "1px solid #ddd", borderRadius: 6, padding: "6px 10px" }}>
          <label style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 6 }}>
            <input type="checkbox" checked={showMissingSimilarity} onChange={(e) => setShowMissingSimilarity(e.target.checked)} />
            Similitud por faltantes iguales
          </label>
          <span style={{ fontSize: 12, color: "#6b7280" }}>Criterio: |pi - pj| ≤ ± tolerancia (porcentaje entero)</span>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: 12 }}>±</span>
            <input
              type="number"
              min={0}
              max={100}
              step={1}
              value={similarityTolerance}
              onChange={(e) => setSimilarityTolerance(Number(e.target.value))}
              style={{ width: 64, fontSize: 12, padding: "2px 6px", border: "1px solid #ddd", borderRadius: 4 }}
            />
            <span style={{ fontSize: 12 }}>%</span>
          </div>
        </div>
      </div>
    </div>
  )
}
