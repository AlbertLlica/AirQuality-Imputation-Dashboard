# Monitor AQI - Calidad del Aire

Dashboard de monitoreo de calidad del aire en tiempo real con soporte para modo oscuro y diseño responsivo.

## Características

### 🎨 Modo Oscuro/Claro
- **Toggle de Tema**: Botón en la esquina superior derecha del dashboard
- **Tres Opciones**:
  - 🌞 **Claro**: Tema claro por defecto
  - 🌙 **Oscuro**: Tema oscuro para mejor experiencia visual
  - 💻 **Sistema**: Se adapta automáticamente a la configuración del sistema

### 🎯 Mejoras de Diseño
- **Colores Adaptativos**: Todos los componentes se adaptan automáticamente al tema seleccionado
- **Transiciones Suaves**: Animaciones y transiciones fluidas entre temas
- **Componentes Responsivos**: Cards y elementos interactivos con efectos hover
- **Paleta de Colores Optimizada**: Colores que mantienen buen contraste en ambos temas

### 📊 Visualizaciones
- **Sparkbox Chart**: Gráfico de análisis temporal con colores adaptativos
- **Time Series Chart**: Serie temporal con soporte para múltiples métricas
- **Colores de Gráficos**: Se adaptan automáticamente al tema seleccionado

## Instalación

```bash
npm install
# o
pnpm install
```

## Uso

### Cambiar Tema
1. Busca el botón de toggle de tema en la esquina superior derecha
2. Haz clic para abrir el menú desplegable
3. Selecciona:
   - **Claro**: Para tema claro
   - **Oscuro**: Para tema oscuro
   - **Sistema**: Para seguir la configuración del sistema

### Navegación
- **Sidebar**: Panel izquierdo con selección de estaciones y estadísticas
- **Dashboard Principal**: Visualizaciones y análisis de datos
- **Filtros Avanzados**: Panel colapsable con opciones de análisis

## Tecnologías

- **Next.js 14**: Framework de React
- **Tailwind CSS**: Framework de CSS utilitario
- **shadcn/ui**: Componentes de UI reutilizables
- **D3.js**: Visualizaciones de datos
- **next-themes**: Gestión de temas

## Estructura del Proyecto

```
├── app/                    # Páginas y layout principal
├── components/            # Componentes reutilizables
│   ├── ui/               # Componentes base de UI
│   ├── visualizations/   # Gráficos y visualizaciones
│   └── theme-toggle.tsx  # Toggle de tema
├── lib/                  # Utilidades y configuraciones
│   └── chart-colors.ts   # Colores adaptativos para gráficos
└── types/                # Definiciones de tipos TypeScript
```

## Personalización

### Colores de Gráficos
Los colores se pueden personalizar en `lib/chart-colors.ts`:

```typescript
export const getChartColors = (isDark: boolean) => {
  if (isDark) {
    return {
      background: '#1e1e1e',
      text: '#ffffff',
      // ... más colores
    }
  } else {
    return {
      background: '#ffffff',
      text: '#000000',
      // ... más colores
    }
  }
}
```

### Estilos CSS
Los estilos personalizados se encuentran en `app/globals.css` con clases utilitarias:

- `.card-hover`: Efectos hover para cards
- `.button-hover`: Efectos hover para botones
- `.sidebar-transition`: Transiciones para sidebar
- `.chart-container`: Contenedor para gráficos

## Data
> **Nota sobre la demo:** la versión publicada no ejecuta los modelos PrisTI, SdaGrin y CoFILL (requieren PyTorch y sus pesos entrenados). Las rutas `/api/impute-*` devuelven una aproximación por interpolación con la misma interfaz, para poder comparar visualmente los métodos.

`public/data/` incluye un subconjunto listo para la demo: **Beijing y Shenzhen** (47 estaciones), datos horarios de **mayo 2014 a abril 2015** (366.162 filas).

Fuente: Yu Zheng et al., *Forecasting Fine-Grained Air Quality Based on Big Data*, KDD 2015, Microsoft Research ([publicación](https://www.microsoft.com/en-us/research/publication/forecasting-fine-grained-air-quality-based-on-big-data/), [dataset completo](https://www.microsoft.com/en-us/research/wp-content/uploads/2016/02/Data-1.zip)). Para usar otras ciudades, descarga el dataset completo y reemplaza los CSV de `public/data/`.
## Contribuir

1. Fork el proyecto
2. Crea una rama para tu feature (`git checkout -b feature/AmazingFeature`)
3. Commit tus cambios (`git commit -m 'Add some AmazingFeature'`)
4. Push a la rama (`git push origin feature/AmazingFeature`)
5. Abre un Pull Request

## Licencia

Este proyecto está bajo la Licencia MIT. Ver el archivo `LICENSE` para más detalles. 