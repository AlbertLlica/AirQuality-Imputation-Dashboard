"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import * as echarts from "echarts"
import { getMetricColor } from "@/lib/chart-colors"
import type { AirQualityData, City, District, Station } from "@/types"

interface Props {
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

type SearchHit =
  | { type: "city"; label: string; id: number }
  | { type: "district"; label: string; id: number; parentId: number }
  | { type: "station"; label: string; id: number; parentId: number }

const CHINA_MAP_KEY = "china_full"
const CHINA_MAP_URL = "https://geo.datav.aliyun.com/areas_v3/bound/100000_full.json"

export default function ChinaHierarchicalMap({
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
}: Props) {
  const chartRef = useRef<HTMLDivElement>(null)
  const chartInstanceRef = useRef<echarts.ECharts | null>(null)
  const geoCacheRef = useRef<Record<string, any>>({})

  const [query, setQuery] = useState("")
  const [showSearch, setShowSearch] = useState(false)

  const metrics = useMemo(
    () =>
      [
        "PM25_Concentration",
        "PM10_Concentration",
        "NO2_Concentration",
        "CO_Concentration",
        "O3_Concentration",
        "SO2_Concentration",
      ] as Array<keyof AirQualityData>,
    [],
  )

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

  const filteredData = useMemo(() => data, [data])

  const cityAgg = useMemo(() => {
    const grouped: Record<number, AirQualityData[]> = {}
    for (const row of filteredData) {
      if (!grouped[row.city_id]) grouped[row.city_id] = []
      grouped[row.city_id].push(row)
    }
    const stationById = new Map<number, Station>()
    for (const s of stations) stationById.set(s.station_id, s)

    const out: Array<{ c: City; lat: number; lon: number; miss: Record<string, number> }> = []
    for (const cid of Object.keys(grouped)) {
      const city = cities.find((c) => c.city_id === +cid)
      if (!city) continue
      let lat = city.latitude
      let lon = city.longitude
      const coordsInvalid = !isFinite(lat) || !isFinite(lon) || (lat === 0 && lon === 0)
      if (coordsInvalid) {
        const stationIds = new Set<number>()
        for (const r of grouped[+cid]) stationIds.add(r.station_id)
        let sumLat = 0,
          sumLon = 0,
          count = 0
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
      out.push({ c: city, lat, lon, miss: computeMissingPerc(grouped[+cid]) })
    }
    return out
  }, [filteredData, cities, stations])

  const districtAggByCity = useMemo(() => {
    const result: Record<number, Array<{ d: District; lat: number; lon: number; miss: Record<string, number> }>> = {}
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
      if (!result[d.city_id]) result[d.city_id] = []
      result[d.city_id].push({ d, lat, lon, miss })
    }
    return result
  }, [filteredData, stations, districts])

  const stationAggByDistrict = useMemo(() => {
    const result: Record<number, Array<{ s: Station; lat: number; lon: number; miss: Record<string, number> }>> = {}
    const groupedByStation: Record<number, AirQualityData[]> = {}
    for (const row of filteredData) {
      if (!groupedByStation[row.station_id]) groupedByStation[row.station_id] = []
      groupedByStation[row.station_id].push(row)
    }
    for (const s of stations) {
      const subset = groupedByStation[s.station_id] || []
      const miss = computeMissingPerc(subset)
      if (!result[s.district_id]) result[s.district_id] = []
      result[s.district_id].push({ s, lat: s.latitude, lon: s.longitude, miss })
    }
    return result
  }, [filteredData, stations])

  const searchHits = useMemo<SearchHit[]>(() => {
    if (!query.trim()) return []
    const q = query.toLowerCase()
    const hits: SearchHit[] = []
    for (const c of cities) {
      if (c.name_english.toLowerCase().includes(q) || (c.name_chinese || "").toLowerCase().includes(q)) {
        hits.push({ type: "city", label: c.name_english, id: c.city_id })
      }
    }
    for (const d of districts) {
      if (d.name_english.toLowerCase().includes(q) || (d.name_chinese || "").toLowerCase().includes(q)) {
        hits.push({ type: "district", label: d.name_english, id: d.district_id, parentId: d.city_id })
      }
    }
    for (const s of stations) {
      if (s.name_english.toLowerCase().includes(q) || (s.name_chinese || "").toLowerCase().includes(q)) {
        hits.push({ type: "station", label: s.name_english, id: s.station_id, parentId: s.district_id })
      }
    }
    return hits.slice(0, 15)
  }, [query, cities, districts, stations])

  useEffect(() => {
    if (!chartRef.current) return
    if (!chartInstanceRef.current) {
      chartInstanceRef.current = echarts.init(chartRef.current)
    }
  }, [])

  useEffect(() => {
    const chart = chartInstanceRef.current
    if (!chart) return

    const totalMissing = (miss: Record<string, number>) =>
      metrics.reduce((s, m) => s + (Number.isFinite(miss[m as string]) ? miss[m as string] : 0), 0)

    const toPie = (name: string, center: [number, number], dataMap: Record<string, number>, radius: number): echarts.SeriesOption => {
      if (!Array.isArray(center) || !isFinite(center[0]) || !isFinite(center[1])) {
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

    const buildSeries = () => {
      const series: echarts.SeriesOption[] = []
      const clickIndexMap: Array<{ type: "city" | "district" | "station"; id: number }> = []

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
        for (const it of cityAgg) {
          if (isFinite(it.lon) && isFinite(it.lat) && (it.lon !== 0 || it.lat !== 0)) {
            const totals = cityAgg.map(x => totalMissing(x.miss))
            const scale = buildRadiusScaler(totals)
            series.push(toPie(it.c.name_english, [it.lon, it.lat], it.miss, scale(totalMissing(it.miss))))
            clickIndexMap.push({ type: "city", id: it.c.city_id })
          }
        }
      } else if (!selectedDistrict) {
        const list = districtAggByCity[selectedCity.city_id] || []
        const totals = list.map(it => totalMissing(it.miss))
        const scale = buildRadiusScaler(totals)
        for (const it of list) {
          if (isFinite(it.lon) && isFinite(it.lat) && (it.lon !== 0 || it.lat !== 0)) {
            series.push(toPie(it.d.name_english, [it.lon, it.lat], it.miss, scale(totalMissing(it.miss))))
            clickIndexMap.push({ type: "district", id: it.d.district_id })
          }
        }
      } else {
        const list = stationAggByDistrict[selectedDistrict.district_id] || []
        const totals = list.map(it => totalMissing(it.miss))
        const scale = buildRadiusScaler(totals)
        for (const it of list) {
          if (isFinite(it.lon) && isFinite(it.lat) && (it.lon !== 0 || it.lat !== 0)) {
            series.push(toPie(it.s.name_english, [it.lon, it.lat], it.miss, scale(totalMissing(it.miss))))
            clickIndexMap.push({ type: "station", id: it.s.station_id })
          }
        }
      }

      chart.off("click")
      chart.on("click", (params: any) => {
        if (params.seriesType !== "pie") return
        const meta = clickIndexMap[params.seriesIndex]
        if (!meta) return
        if (meta.type === "city") {
          const c = cities.find((x) => x.city_id === meta.id)
          if (c) onCitySelect(c)
        } else if (meta.type === "district") {
          const d = districts.find((x) => x.district_id === meta.id)
          if (d) onDistrictSelect(d)
        } else {
          const s = stations.find((x) => x.station_id === meta.id)
          if (s) onStationSelect(s)
        }
      })

      return series
    }

    const render = (geoJson: any) => {
      try {
        echarts.registerMap(CHINA_MAP_KEY, geoJson)
      } catch {}

      const option: echarts.EChartsOption = {
        geo: {
          map: CHINA_MAP_KEY,
          roam: true,
          zoom: selectedCity ? 2.8 : 1.1,
          center: selectedCity ? [selectedCity.longitude, selectedCity.latitude] : undefined,
          label: { show: false },
          itemStyle: { areaColor: "#f5f5f5", borderColor: "#c7c7c7" },
          emphasis: { itemStyle: { areaColor: "#e4efff" } },
        },
        legend: {
          data: metrics.map((m) => (m as string).replace("_Concentration", "")),
          bottom: "0%",
          textStyle: { fontSize: 10 },
        },
        tooltip: { trigger: "item" },
        series: buildSeries(),
      }

      chart.setOption(option, { notMerge: true, lazyUpdate: true })
    }

    if (geoCacheRef.current[CHINA_MAP_KEY]) {
      render(geoCacheRef.current[CHINA_MAP_KEY])
    } else {
      fetch(CHINA_MAP_URL)
        .then((r) => r.json())
        .then((j) => {
          geoCacheRef.current[CHINA_MAP_KEY] = j
          render(j)
        })
        .catch((err) => {
          console.error("Error loading china map:", err)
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
  }, [selectedCity, selectedDistrict, cityAgg, districtAggByCity, stationAggByDistrict, cities, districts, stations, metrics, onCitySelect, onDistrictSelect, onStationSelect])

  useEffect(() => {
    return () => {
      if (chartInstanceRef.current) {
        chartInstanceRef.current.dispose()
        chartInstanceRef.current = null
      }
    }
  }, [])

  const handleHit = (hit: SearchHit) => {
    setShowSearch(false)
    setQuery("")
    if (hit.type === "city") {
      const city = cities.find((c) => c.city_id === hit.id)
      if (city) {
        onCitySelect(city)
        onDistrictSelect(null)
        onStationSelect(null)
      }
    } else if (hit.type === "district") {
      const district = districts.find((d) => d.district_id === hit.id)
      if (district) {
        const city = cities.find((c) => c.city_id === district.city_id)
        onCitySelect(city ?? null)
        onDistrictSelect(district)
        onStationSelect(null)
      }
    } else {
      const station = stations.find((s) => s.station_id === hit.id)
      if (station) {
        const district = districts.find((d) => d.district_id === station.district_id)
        const city = district ? cities.find((c) => c.city_id === district.city_id) : null
        onCitySelect(city ?? null)
        if (district) onDistrictSelect(district)
        onStationSelect(station)
      }
    }
  }

  return (
    <div className="relative w-full h-[620px] rounded-lg border border-border overflow-hidden bg-card">
      <div ref={chartRef} className="w-full h-full" />

      <div className="absolute top-3 left-3 flex gap-2 flex-wrap">
        <button
          onClick={() => {
            onCitySelect(null)
            onDistrictSelect(null)
            onStationSelect(null)
          }}
          className="px-3 py-2 text-xs bg-white border border-border rounded-md shadow-sm hover:bg-muted"
        >
          Ver todas las ciudades
        </button>
        <button
          disabled={!selectedCity}
          onClick={() => {
            onDistrictSelect(null)
            onStationSelect(null)
          }}
          className="px-3 py-2 text-xs bg-white border border-border rounded-md shadow-sm hover:bg-muted disabled:opacity-50"
        >
          Ver distritos
        </button>
        <button
          disabled={!selectedDistrict}
          onClick={() => {
            onStationSelect(null)
          }}
          className="px-3 py-2 text-xs bg-white border border-border rounded-md shadow-sm hover:bg-muted disabled:opacity-50"
        >
          Ver estaciones
        </button>
        <button
          onClick={() => setShowSearch((v) => !v)}
          className="px-3 py-2 text-xs bg-primary text-primary-foreground rounded-md shadow-sm hover:opacity-90"
        >
          {showSearch ? "Cerrar búsqueda" : "Búsqueda jerárquica"}
        </button>
      </div>

      {showSearch && (
        <div className="absolute top-14 left-3 w-80 bg-white border border-border rounded-md shadow-lg p-3 space-y-2">
          <div className="text-xs font-medium text-muted-foreground">Busca por ciudad, distrito o estación</div>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
            className="w-full border border-border rounded-md px-2 py-1 text-sm"
            placeholder="Beijing, Guangzhou, Shenzen..."
          />
          <div className="max-h-64 overflow-auto space-y-1">
            {searchHits.length === 0 ? (
              <div className="text-xs text-muted-foreground">Sin resultados</div>
            ) : (
              searchHits.map((hit) => (
                <button
                  key={`${hit.type}-${hit.id}`}
                  onClick={() => handleHit(hit)}
                  className="w-full text-left text-sm px-2 py-1 rounded hover:bg-muted flex justify-between"
                >
                  <span>{hit.label}</span>
                  <span className="text-[10px] uppercase text-muted-foreground">{hit.type}</span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}
