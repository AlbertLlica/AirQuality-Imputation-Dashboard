"use client"

import { useEffect, useState } from "react"
import { cn } from "@/lib/utils"

type ImputationMethod = "knn" | "linear" | "moving" | "pristi" | "pytorch"

interface Props {
  selectedMethods: Set<string>
  onChangeMethods: (next: Set<string>) => void
  pytorchModelName: string
  onPyTorchModelChange: (name: string) => void
}

const METHOD_LABELS: Record<ImputationMethod, string> = {
  knn: "KNN",
  linear: "Lineal",
  moving: "Media móvil",
  pristi: "PrisTI",
  pytorch: "PyTorch (.pth)",
}

export default function ImputationPanel({ selectedMethods, onChangeMethods, pytorchModelName, onPyTorchModelChange }: Props) {
  const [modelExists, setModelExists] = useState<boolean | null>(null)
  const [checking, setChecking] = useState(false)

  const toggle = (method: ImputationMethod) => {
    const next = new Set(selectedMethods)
    if (next.has(method)) next.delete(method)
    else next.add(method)
    onChangeMethods(next)
  }

  useEffect(() => {
    let active = true
    const check = async () => {
      setChecking(true)
      try {
        const res = await fetch(`/models/${pytorchModelName}`, { method: "HEAD" })
        if (!active) return
        setModelExists(res.ok)
      } catch {
        if (!active) return
        setModelExists(false)
      } finally {
        if (active) setChecking(false)
      }
    }
    check()
    return () => {
      active = false
    }
  }, [pytorchModelName])

  return (
    <section className="rounded-lg border border-slate-200 bg-slate-50 p-4 shadow-sm">
      <header className="flex items-center justify-between">
        <div>
          <p className="text-sm font-semibold text-slate-600 uppercase tracking-wide">Imputación</p>
          <h2 className="text-xl font-bold text-slate-900">Selecciona métodos</h2>
          <p className="text-sm text-slate-600">Puedes combinar algoritmos locales y un modelo PyTorch (.pth).</p>
        </div>
      </header>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {(Object.keys(METHOD_LABELS) as ImputationMethod[]).map((method) => (
          <label
            key={method}
            className={cn(
              "flex items-center justify-between gap-3 rounded border p-3 transition",
              selectedMethods.has(method) ? "border-indigo-500 bg-white shadow" : "border-slate-200 bg-white",
            )}
          >
            <div className="flex items-center gap-2">
              <input type="checkbox" checked={selectedMethods.has(method)} onChange={() => toggle(method)} />
              <span className="font-medium text-slate-800">{METHOD_LABELS[method]}</span>
            </div>
            {method === "pytorch" && (
              <span
                className={cn(
                  "text-xs font-semibold px-2 py-1 rounded-full",
                  modelExists === null
                    ? "bg-slate-200 text-slate-700"
                    : modelExists
                    ? "bg-emerald-100 text-emerald-700"
                    : "bg-rose-100 text-rose-700",
                )}
              >
                {checking ? "Verificando..." : modelExists === null ? "Sin verificar" : modelExists ? "Encontrado" : "No encontrado"}
              </span>
            )}
          </label>
        ))}
      </div>

      <div className="mt-4 space-y-2 rounded border border-slate-200 bg-white p-3">
        <p className="text-sm font-semibold text-slate-800">Nombre del modelo (.pth en public/models)</p>
        <input
          className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
          value={pytorchModelName}
          onChange={(e) => onPyTorchModelChange(e.target.value.trim())}
          placeholder="model.pth"
        />
        <p className="text-xs text-slate-500">El archivo debe estar en public/models/&lt;nombre&gt;.pth accesible vía /models/&lt;nombre&gt;.</p>
      </div>
    </section>
  )
}
