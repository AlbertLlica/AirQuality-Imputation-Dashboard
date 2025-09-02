export interface AirQualityData {
  time: Date
  station_id: number
  station_name: string
  city_id: number
  city_name: string
  district_id: number
  district_name: string
  PM25_Concentration: number
  PM10_Concentration: number
  NO2_Concentration: number
  CO_Concentration: number
  O3_Concentration: number
  SO2_Concentration: number
  latitude: number
  longitude: number
  cluster_id: string
}

export interface Station {
  station_id: number
  name_chinese: string
  name_english: string
  latitude: number
  longitude: number
  district_id: number
}

export interface City {
  city_id: number
  name_chinese: string
  name_english: string
  latitude: number
  longitude: number
  cluster_id: string
  GID_1: string
}

export interface District {
  district_id: number
  name_chinese: string
  name_english: string
  city_id: number
}
