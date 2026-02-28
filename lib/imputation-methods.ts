"use client"

export type ImputationMethod = "knn" | "linear" | "moving" | "pristi" | "sdagrin" | "cofill"

export interface TimeSeriesPoint {
  time: string
  value: number | null
}

const PRISTI_MODEL_BY_METRIC: Record<string, string> = {
  PM25_Concentration: "modelpm25.pth",
  PM10_Concentration: "modelpm10.pth",
  CO_Concentration: "modelco.pth",
  NO2_Concentration: "modelno2.pth",
  O3_Concentration: "modelo3.pth",
  SO2_Concentration: "modelso2.pth",
}

const knnImpute = (arr: (number | null)[], k = 4): (number | null)[] => {
  const n = arr.length
  const res = new Array(n).fill(null) as (number | null)[]
  for (let i = 0; i < n; i++) {
    if (arr[i] != null) continue
    const candidates: Array<{ d: number; v: number }> = []
    for (let j = 0; j < n; j++) {
      if (arr[j] == null) continue
      candidates.push({ d: Math.abs(j - i), v: arr[j] as number })
    }
    candidates.sort((a, b) => a.d - b.d)
    const pick = candidates.slice(0, Math.min(k, candidates.length))
    if (!pick.length) continue
    let num = 0
    let den = 0
    for (const c of pick) {
      const w = 1 / (c.d + 1)
      num += c.v * w
      den += w
    }
    res[i] = den > 0 ? num / den : null
  }
  return res
}

const linearImpute = (arr: (number | null)[]): (number | null)[] => {
  const n = arr.length
  const res = new Array(n).fill(null) as (number | null)[]
  for (let i = 0; i < n; i++) {
    if (arr[i] != null) continue
    let p = i - 1
    while (p >= 0 && arr[p] == null) p--
    let q = i + 1
    while (q < n && arr[q] == null) q++
    if (p >= 0 && q < n) {
      const vp = arr[p] as number
      const vq = arr[q] as number
      const t = (i - p) / (q - p)
      res[i] = vp + t * (vq - vp)
    } else if (p >= 0) {
      res[i] = arr[p]
    } else if (q < n) {
      res[i] = arr[q]
    }
  }
  return res
}

const movingImpute = (arr: (number | null)[], win = 3): (number | null)[] => {
  const n = arr.length
  const res = new Array(n).fill(null) as (number | null)[]
  for (let i = 0; i < n; i++) {
    if (arr[i] != null) continue
    let sum = 0
    let cnt = 0
    for (let d = -win; d <= win; d++) {
      if (d === 0) continue
      const j = i + d
      if (j < 0 || j >= n) continue
      if (arr[j] == null) continue
      sum += arr[j] as number
      cnt++
    }
    if (cnt > 0) res[i] = sum / cnt
  }
  return res
}

export const computeImputationFor = (base: (number | null)[], method: ImputationMethod): (number | null)[] => {
  if (method === "knn") return knnImpute(base)
  if (method === "linear") return linearImpute(base)
  if (method === "moving") return movingImpute(base)
  if (method === "pristi") throw new Error("computeImputationFor no soporta PrisTI directamente")
  if (method === "sdagrin") throw new Error("computeImputationFor no soporta SdaGrin directamente")
  if (method === "cofill") throw new Error("computeImputationFor no soporta Cofill directamente")
  throw new Error(`Método de imputación no soportado: ${method}`)
}


export async function imputeWithSdagrin(points: TimeSeriesPoint[], modelName = "model.ckpt") {
  const payload = { data: points, modelName }
  try {
    const res = await fetch("/api/impute-sdagrin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
    if (!res.ok) throw new Error(`Status ${res.status}`)
    const json = await res.json()
    return json.imputed as number[]
  } catch (err) {
    console.warn("Fallo SdaGrin remoto, usando fallback local", err)
    return computeImputationFor(
      points.map((p) => p.value),
      "linear",
    )
  }
}

export async function imputeWithCofill(points: TimeSeriesPoint[], modelName = "model.pth") {
  const payload = { data: points, modelName }
  try {
    const res = await fetch("/api/impute-cofill", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
    if (!res.ok) throw new Error(`Status ${res.status}`)
    const json = await res.json()
    return json.imputed as number[]
  } catch (err) {
    console.warn("Fallo Cofill remoto, usando fallback lineal", err)
    return computeImputationFor(
      points.map((p) => p.value),
      "linear",
    )
  }
}

export async function imputeWithPristi(points: TimeSeriesPoint[], metricKey: string) {
  const modelName = PRISTI_MODEL_BY_METRIC[metricKey] || "modelpristi.pth"
  const payload = { data: points, modelName }
  try {
    // Verificar que el modelo exista antes de llamar al API para evitar 404 innecesarios
    const head = await fetch(`/models/pristi/${modelName}`, { method: "HEAD" })
    if (!head.ok) {
      throw new Error(`Modelo PrisTI faltante: ${modelName}`)
    }

    const res = await fetch("/api/impute-pristi", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
    if (!res.ok) throw new Error(`Status ${res.status}`)
    const json = await res.json()
    return json.imputed as number[]
  } catch (err) {
    console.warn("Fallo PrisTI remoto, usando fallback local", err)
    return computeImputationFor(points.map((p) => p.value), "linear")
  }
}
