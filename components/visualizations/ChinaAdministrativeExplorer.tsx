"use client"

import { useRef, useEffect, useMemo, useState } from "react"
import * as echarts from "echarts"
import { getMetricColor } from "@/lib/chart-colors"
import type { AirQualityData, Station, City, District } from "@/types"

interface ChinaAdministrativeExplorerProps {
  stations: Station[]
  cities: City[]
  districts: District[]
  data: AirQualityData[]
  selectedCity?: City | null
  selectedDistrict?: District | null
  selectedStation?: Station | null
  onCitySelect?: (city: City | null) => void
  onDistrictSelect?: (district: District | null) => void
  onStationSelect?: (station: Station | null) => void
}

// Comprehensive province mapping for China
const PROVINCE_MAPPING: Record<string, { code: string; name: string; englishName: string }> = {
  "11": { code: "11", name: "北京市", englishName: "Beijing" },
  "12": { code: "12", name: "天津市", englishName: "Tianjin" },
  "13": { code: "13", name: "河北省", englishName: "Hebei" },
  "14": { code: "14", name: "山西省", englishName: "Shanxi" },
  "15": { code: "15", name: "内蒙古自治区", englishName: "Inner Mongolia" },
  "21": { code: "21", name: "辽宁省", englishName: "Liaoning" },
  "22": { code: "22", name: "吉林省", englishName: "Jilin" },
  "23": { code: "23", name: "黑龙江省", englishName: "Heilongjiang" },
  "31": { code: "31", name: "上海市", englishName: "Shanghai" },
  "32": { code: "32", name: "江苏省", englishName: "Jiangsu" },
  "33": { code: "33", name: "浙江省", englishName: "Zhejiang" },
  "34": { code: "34", name: "安徽省", englishName: "Anhui" },
  "35": { code: "35", name: "福建省", englishName: "Fujian" },
  "36": { code: "36", name: "江西省", englishName: "Jiangxi" },
  "37": { code: "37", name: "山东省", englishName: "Shandong" },
  "41": { code: "41", name: "河南省", englishName: "Henan" },
  "42": { code: "42", name: "湖北省", englishName: "Hubei" },
  "43": { code: "43", name: "湖南省", englishName: "Hunan" },
  "44": { code: "44", name: "广东省", englishName: "Guangdong" },
  "45": { code: "45", name: "广西壮族自治区", englishName: "Guangxi" },
  "46": { code: "46", name: "海南省", englishName: "Hainan" },
  "50": { code: "50", name: "重庆市", englishName: "Chongqing" },
  "51": { code: "51", name: "四川省", englishName: "Sichuan" },
  "52": { code: "52", name: "贵州省", englishName: "Guizhou" },
  "53": { code: "53", name: "云南省", englishName: "Yunnan" },
  "54": { code: "54", name: "西藏自治区", englishName: "Tibet" },
  "61": { code: "61", name: "陕西省", englishName: "Shaanxi" },
  "62": { code: "62", name: "甘肃省", englishName: "Gansu" },
  "63": { code: "63", name: "青海省", englishName: "Qinghai" },
  "64": { code: "64", name: "宁夏回族自治区", englishName: "Ningxia" },
  "65": { code: "65", name: "新疆维吾尔自治区", englishName: "Xinjiang" },
  "71": { code: "71", name: "台湾省", englishName: "Taiwan" },
  "81": { code: "81", name: "香港特别行政区", englishName: "Hong Kong" },
  "82": { code: "82", name: "澳门特别行政区", englishName: "Macau" }
}

const PROVINCE_CODES = Object.keys(PROVINCE_MAPPING)

type ViewLevel = "country" | "province" | "city" | "district" | "station"

export default function ChinaAdministrativeExplorer({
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
}: ChinaAdministrativeExplorerProps) {
  const chartRef = useRef<HTMLDivElement>(null)
  const chartInstanceRef = useRef<echarts.ECharts | null>(null)
  const geoCacheRef = useRef<Record<string, any>>({})
  const [viewLevel, setViewLevel] = useState<ViewLevel>("country")
  const [selectedProvince, setSelectedProvince] = useState<string | null>(null)
  const [showLabels, setShowLabels] = useState(true)
  const [showDataOverlay, setShowDataOverlay] = useState(true)
  const [selectedMetric, setSelectedMetric] = useState<string>("PM25_Concentration")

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

  const filteredData = useMemo(() => data, [data])

  const computeAvgMetric = (subset: AirQualityData[], metric: keyof AirQualityData): number => {
    if (subset.length === 0) return NaN
    let sum = 0
    let count = 0
    for (const item of subset) {
      const value = item[metric] as number
      if (!isNaN(value) && value !== null && value !== undefined) {
        sum += value
        count++
      }
    }
    return count > 0 ? +(sum / count).toFixed(2) : NaN
  }

  const getAQIColor = (value: number) => {
    if (!isFinite(value)) return "#e5e7eb"
    if (value <= 50) return "#00e400"
    if (value <= 100) return "#ffff00"
    if (value <= 150) return "#ff7e00"
    if (value <= 200) return "#ff0000"
    if (value <= 300) return "#8f3f97"
    return "#7e0023"
  }

  // Aggregate data by administrative level
  const provinceAgg = useMemo(() => {
    const result: Record<string, { data: AirQualityData[]; cities: City[]; stations: Station[] }> = {}
    
    // Initialize all provinces
    for (const code of PROVINCE_CODES) {
      result[code] = { data: [], cities: [], stations: [] }
    }

    // Group data by province (using city coordinates to determine province)
    for (const item of filteredData) {
      const city = cities.find(c => c.city_id === item.city_id)
      if (city) {
        // Simple province detection based on city patterns
        let provinceCode = "44" // default to Guangdong
        const cityName = (city.name_english || "").toLowerCase()
        
        if (cityName.includes("beijing")) provinceCode = "11"
        else if (cityName.includes("shanghai")) provinceCode = "31"
        else if (cityName.includes("tianjin")) provinceCode = "12"
        else if (cityName.includes("chongqing")) provinceCode = "50"
        else if (cityName.includes("guangzhou") || cityName.includes("shenzhen") || cityName.includes("dongguan")) provinceCode = "44"
        else if (cityName.includes("hangzhou") || cityName.includes("ningbo")) provinceCode = "33"
        else if (cityName.includes("nanjing") || cityName.includes("suzhou")) provinceCode = "32"
        else if (cityName.includes("jinan") || cityName.includes("qingdao")) provinceCode = "37"
        else if (cityName.includes("wuhan")) provinceCode = "42"
        else if (cityName.includes("chengdu")) provinceCode = "51"
        else if (cityName.includes("xian")) provinceCode = "61"
        
        result[provinceCode].data.push(item)
      }
    }

    // Group cities and stations by province
    for (const city of cities) {
      let provinceCode = "44"
      const cityName = (city.name_english || "").toLowerCase()
      
      if (cityName.includes("beijing")) provinceCode = "11"
      else if (cityName.includes("shanghai")) provinceCode = "31"
      else if (cityName.includes("tianjin")) provinceCode = "12"
      else if (cityName.includes("chongqing")) provinceCode = "50"
      else if (cityName.includes("guangzhou") || cityName.includes("shenzhen")) provinceCode = "44"
      else if (cityName.includes("hangzhou")) provinceCode = "33"
      else if (cityName.includes("nanjing")) provinceCode = "32"
      else if (cityName.includes("jinan")) provinceCode = "37"
      else if (cityName.includes("wuhan")) provinceCode = "42"
      else if (cityName.includes("chengdu")) provinceCode = "51"
      else if (cityName.includes("xian")) provinceCode = "61"
      
      result[provinceCode].cities.push(city)
    }

    for (const station of stations) {
      const city = cities.find(c => c.city_id === station.district_id)
      if (city) {
        let provinceCode = "44"
        const cityName = (city.name_english || "").toLowerCase()
        
        if (cityName.includes("beijing")) provinceCode = "11"
        else if (cityName.includes("shanghai")) provinceCode = "31"
        else if (cityName.includes("tianjin")) provinceCode = "12"
        else if (cityName.includes("chongqing")) provinceCode = "50"
        else if (cityName.includes("guangzhou") || cityName.includes("shenzhen")) provinceCode = "44"
        else if (cityName.includes("hangzhou")) provinceCode = "33"
        else if (cityName.includes("nanjing")) provinceCode = "32"
        else if (cityName.includes("jinan")) provinceCode = "37"
        else if (cityName.includes("wuhan")) provinceCode = "42"
        else if (cityName.includes("chengdu")) provinceCode = "51"
        else if (cityName.includes("xian")) provinceCode = "61"
        
        result[provinceCode].stations.push(station)
      }
    }

    return result
  }, [filteredData, cities, stations])

  const cityAgg = useMemo(() => {
    const result: Record<number, AirQualityData[]> = {}
    for (const item of filteredData) {
      if (!result[item.city_id]) result[item.city_id] = []
      result[item.city_id].push(item)
    }
    return result
  }, [filteredData])

  const districtAgg = useMemo(() => {
    const result: Record<number, AirQualityData[]> = {}
    for (const item of filteredData) {
      if (!result[item.district_id]) result[item.district_id] = []
      result[item.district_id].push(item)
    }
    return result
  }, [filteredData])

  // Preload province geojsons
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

    const render = (geoJson: any, mapName: string) => {
      try { echarts.registerMap(mapName, geoJson) } catch {}

      const series: echarts.SeriesOption[] = []

      // Map visualization based on view level
      if (viewLevel === "country") {
        // Show provinces with data overlay
        if (showDataOverlay) {
          const provinceData = PROVINCE_CODES.map(code => {
            const avgValue = computeAvgMetric(provinceAgg[code].data, selectedMetric as keyof AirQualityData)
            return {
              name: PROVINCE_MAPPING[code].englishName,
              value: avgValue,
              itemStyle: { areaColor: getAQIColor(avgValue) }
            }
          })

          series.push({
            type: "map",
            map: mapName,
            data: provinceData,
            label: {
              show: showLabels,
              formatter: (params: any) => params.name,
              color: "#333",
              fontSize: 10
            },
            emphasis: {
              label: { show: true, color: "#000", fontSize: 12 },
              itemStyle: { areaColor: "#ffd700" }
            },
            tooltip: {
              formatter: (params: any) => {
                const code = Object.keys(PROVINCE_MAPPING).find(c => PROVINCE_MAPPING[c].englishName === params.name)
                if (code) {
                  const province = provinceAgg[code]
                  return `
                    <strong>${params.name}</strong><br/>
                    Cities: ${province.cities.length}<br/>
                    Stations: ${province.stations.length}<br/>
                    Data Points: ${province.data.length}<br/>
                    Avg ${selectedMetric.replace("_Concentration", "")}: ${params.value || 'N/A'}
                  `
                }
                return params.name
              }
            }
          } as echarts.SeriesOption)
        }

        // Add city markers
        const cityMarkers = cities.map(city => ({
          name: city.name_english,
          value: [city.longitude, city.latitude],
          symbolSize: 6,
          itemStyle: { color: "#ff6b6b" }
        }))

        if (cityMarkers.length > 0) {
          series.push({
            type: "scatter",
            coordinateSystem: "geo",
            data: cityMarkers,
            symbolSize: 4,
            itemStyle: { color: "#ff6b6b", opacity: 0.8 },
            tooltip: {
              formatter: (params: any) => `${params.name}<br/>Lat: ${params.value[1]}<br/>Lon: ${params.value[0]}`
            }
          } as echarts.SeriesOption)
        }
      } else if (viewLevel === "province" && selectedProvince) {
        // Show cities within selected province
        const provinceCities = provinceAgg[selectedProvince].cities
        const cityData = provinceCities.map(city => {
          const avgValue = computeAvgMetric(cityAgg[city.city_id] || [], selectedMetric as keyof AirQualityData)
          return {
            name: city.name_english,
            value: [city.longitude, city.latitude, avgValue],
            symbolSize: Math.max(8, Math.min(20, avgValue / 10)),
            itemStyle: { color: getAQIColor(avgValue) }
          }
        })

        series.push({
          type: "scatter",
          coordinateSystem: "geo",
          data: cityData,
          symbolSize: (data: any) => data[2] ? Math.max(8, Math.min(20, data[2] / 10)) : 8,
          itemStyle: { color: (params: any) => getAQIColor(params.data[2]) },
          label: {
            show: showLabels,
            formatter: (params: any) => params.name,
            position: "top",
            fontSize: 9,
            color: "#333"
          },
          tooltip: {
            formatter: (params: any) => {
              const city = provinceCities.find(c => c.name_english === params.name)
              if (city) {
                const cityData = cityAgg[city.city_id] || []
                return `
                  <strong>${params.name}</strong><br/>
                  Lat: ${params.value[1]}<br/>
                  Lon: ${params.value[0]}<br/>
                  Data Points: ${cityData.length}<br/>
                  Avg ${selectedMetric.replace("_Concentration", "")}: ${params.value[2] || 'N/A'}
                `
              }
              return params.name
            }
          }
        } as echarts.SeriesOption)
      }

      // Handle click events
      chart.off("click")
      chart.on("click", (params: any) => {
        if (viewLevel === "country" && params.seriesType === "map") {
          const code = Object.keys(PROVINCE_MAPPING).find(c => PROVINCE_MAPPING[c].englishName === params.name)
          if (code) {
            setSelectedProvince(code)
            setViewLevel("province")
          }
        } else if (viewLevel === "province" && params.seriesType === "scatter") {
          const city = cities.find(c => c.name_english === params.name)
          if (city && onCitySelect) {
            onCitySelect(city)
          }
        }
      })

      const option: echarts.EChartsOption = {
        geo: viewLevel === "country" ? {
          map: "china",
          roam: true,
          zoom: 1,
          label: { show: false },
          itemStyle: { areaColor: "#f0f0f0", borderColor: "#999" },
          emphasis: { itemStyle: { areaColor: "#e0eaff" } },
        } : {
          map: mapName,
          roam: true,
          zoom: 2,
          label: { show: false },
          itemStyle: { areaColor: "#f0f0f0", borderColor: "#999" },
          emphasis: { itemStyle: { areaColor: "#e0eaff" } },
        },
        tooltip: { trigger: "item" },
        series,
      }

      chart.setOption(option, { notMerge: true, lazyUpdate: true })
    }

    // Load appropriate map
    if (viewLevel === "country") {
      const chinaUrl = "https://geo.datav.aliyun.com/areas_v3/bound/100000_full.json"
      if (geoCacheRef.current["china"]) {
        render(geoCacheRef.current["china"], "china")
      } else {
        fetch(chinaUrl)
          .then(r => r.json())
          .then(j => {
            geoCacheRef.current["china"] = j
            render(j, "china")
          })
          .catch(err => {
            console.error("Error loading China map:", err)
          })
      }
    } else if (viewLevel === "province" && selectedProvince) {
      const mapName = `province_${selectedProvince}`
      const url = `/geojson/geometryProvince/${selectedProvince}.json`
      
      if (geoCacheRef.current[mapName]) {
        render(geoCacheRef.current[mapName], mapName)
      } else {
        fetch(url)
          .then(r => r.json())
          .then(j => {
            geoCacheRef.current[mapName] = j
            render(j, mapName)
          })
          .catch(err => {
            console.error("Error loading province map:", err)
            // Fallback to country view
            setViewLevel("country")
            setSelectedProvince(null)
          })
      }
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
  }, [viewLevel, selectedProvince, showLabels, showDataOverlay, selectedMetric, cities, provinceAgg, cityAgg, onCitySelect])

  useEffect(() => {
    return () => {
      if (chartInstanceRef.current) {
        chartInstanceRef.current.dispose()
        chartInstanceRef.current = null
      }
    }
  }, [])

  const handleBackToCountry = () => {
    setViewLevel("country")
    setSelectedProvince(null)
  }

  const handleBackToProvince = () => {
    setViewLevel("province")
  }

  return (
    <div style={{ position: "relative", width: "100%", height: "700px" }}>
      <div ref={chartRef} style={{ width: "100%", height: "100%" }} />
      
      {/* Control Panel */}
      <div style={{ 
        position: "absolute", 
        top: 8, 
        right: 8, 
        display: "flex", 
        gap: 8, 
        flexWrap: "wrap", 
        alignItems: "center",
        background: "rgba(255, 255, 255, 0.95)",
        padding: "12px",
        borderRadius: "8px",
        border: "1px solid #ddd",
        maxWidth: "400px"
      }}>
        
        {/* Navigation */}
        <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
          {viewLevel !== "country" && (
            <button
              onClick={handleBackToCountry}
              style={{ 
                padding: "6px 10px", 
                fontSize: 12, 
                background: "#3b82f6", 
                color: "white",
                border: "none", 
                borderRadius: 6, 
                cursor: "pointer" 
              }}
            >
              ← China
            </button>
          )}
          {viewLevel === "province" && selectedProvince && (
            <span style={{ fontSize: 12, fontWeight: "bold", color: "#1f2937" }}>
              {PROVINCE_MAPPING[selectedProvince]?.englishName}
            </span>
          )}
        </div>

        {/* Display Options */}
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <label style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 6 }}>
            <input 
              type="checkbox" 
              checked={showLabels} 
              onChange={(e) => setShowLabels(e.target.checked)} 
            />
            Show Labels
          </label>
          <label style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 6 }}>
            <input 
              type="checkbox" 
              checked={showDataOverlay} 
              onChange={(e) => setShowDataOverlay(e.target.checked)} 
            />
            Show Data Overlay
          </label>
        </div>

        {/* Metric Selection */}
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ fontSize: 12, fontWeight: "bold", color: "#1f2937" }}>Metric:</span>
          <select
            value={selectedMetric}
            onChange={(e) => setSelectedMetric(e.target.value)}
            style={{ 
              fontSize: 12, 
              padding: "4px 6px", 
              border: "1px solid #ddd", 
              borderRadius: 4 
            }}
          >
            {metrics.map(metric => (
              <option key={metric} value={metric}>
                {metric.replace("_Concentration", "")}
              </option>
            ))}
          </select>
        </div>

        {/* Legend */}
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={{ fontSize: 12, fontWeight: "bold", color: "#1f2937" }}>AQI Scale:</span>
          <div style={{ display: "flex", gap: 2, alignItems: "center" }}>
            <div style={{ width: 12, height: 12, backgroundColor: "#00e400" }}></div>
            <span style={{ fontSize: 10 }}>Good</span>
          </div>
          <div style={{ display: "flex", gap: 2, alignItems: "center" }}>
            <div style={{ width: 12, height: 12, backgroundColor: "#ffff00" }}></div>
            <span style={{ fontSize: 10 }}>Moderate</span>
          </div>
          <div style={{ display: "flex", gap: 2, alignItems: "center" }}>
            <div style={{ width: 12, height: 12, backgroundColor: "#ff7e00" }}></div>
            <span style={{ fontSize: 10 }}>Unhealthy</span>
          </div>
          <div style={{ display: "flex", gap: 2, alignItems: "center" }}>
            <div style={{ width: 12, height: 12, backgroundColor: "#ff0000" }}></div>
            <span style={{ fontSize: 10 }}>Very Unhealthy</span>
          </div>
          <div style={{ display: "flex", gap: 2, alignItems: "center" }}>
            <div style={{ width: 12, height: 12, backgroundColor: "#8f3f97" }}></div>
            <span style={{ fontSize: 10 }}>Hazardous</span>
          </div>
        </div>
      </div>

      {/* Info Panel */}
      <div style={{ 
        position: "absolute", 
        bottom: 8, 
        left: 8, 
        background: "rgba(255, 255, 255, 0.95)",
        padding: "8px 12px",
        borderRadius: "6px",
        border: "1px solid #ddd",
        fontSize: 11,
        color: "#4b5563"
      }}>
        <div><strong>China Administrative Explorer</strong></div>
        <div>Click provinces to explore • Click cities for details</div>
        <div>Total: {cities.length} cities, {stations.length} stations, {data.length} data points</div>
      </div>
    </div>
  )
}
