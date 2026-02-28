import pandas as pd

def filtrar_fechas(input_csv, output_csv):
    # Leer CSV
    df = pd.read_csv(input_csv)

    # Convertir a datetime (coerce fuerza NaT si la fecha es inválida o vacía)
    df['time'] = pd.to_datetime(df['time'], errors='coerce')

    # Eliminar filas sin fecha válida
    df = df.dropna(subset=['time'])

    # Filtrar solo años 2014 y 2015
    df = df[(df['time'].dt.year == 2014) | (df['time'].dt.year == 2015)]

    # Guardar CSV limpio
    df.to_csv(output_csv, index=False)

    print(f"Archivo filtrado guardado en: {output_csv}")


# Ejemplo de uso
if __name__ == "__main__":
    filtrar_fechas("datos_original.csv", "datos_filtrados_2014_2015.csv")
