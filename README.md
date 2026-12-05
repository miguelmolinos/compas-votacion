# Compás — Votación de Repertorio para Bandas

Aplicación web completa y responsive (móvil y escritorio) para automatizar propuestas, votación ciega clasificada, desempates en la zona de corte y auditoría transparente de repertorio musical.

## Arquitectura

- **Frontend (`src/`)**: React 19 + Vite + Vanilla CSS (sistema de diseño propio responsive, soporte táctil y drag-and-drop).
- **Backend (`server/`)**: Express 5 + API REST con privacidad de voto ciego aplicada en servidor + **SQLite persistente** (`node:sqlite` integrado en Node 22, modo WAL en `data/compas.sqlite`).
- **Motor de dominio (`server/engine.js`)**: lógica pura y probada con tests unitarios (`node --test`) para:
  - Validación de reglas ($N$ miembros, $P$ propuestas por persona, $R \le (N-1)P$ canciones rankeadas, corte final $K$).
  - Bloqueo estricto de autovoto (ningún miembro ve ni puede puntuar sus propias propuestas).
  - Voto ciego en servidor (las puntuaciones parciales y votos ajenos nunca salen de la API hasta alcanzar el 100% de participación).
  - Detección de empate en la línea de corte y rondas de desempate ciegas respetando autoría (con exención automática si a un autor le queda menos de 2 candidatas ajenas).
  - Auditoría final completa «Quién votó qué», desglose suma a suma y exportación a WhatsApp y CSV.

## Comandos

```bash
# Instalar dependencias
npm install

# Ejecutar pruebas automáticas (motor + API + privacidad + desempate)
npm test

# Modo desarrollo (API en :3001 + Vite con recarga en :3000)
npm run dev

# Compilar y ejecutar en producción en un solo puerto (:3000)
npm run build
npm start
```

## Rutas principales

- `/` — Configuración de nuevas votaciones, lanzador de simulaciones de ejemplo y votaciones guardadas.
- `/v/:slug` — Enlace único compartible de participación sin registro (identificación, propuestas, votación ciega y desempate).
- `/r/:slug` — Enlace final de resultados y auditoría completa (bloqueado automáticamente con HTTP 423 hasta que votan todos).
