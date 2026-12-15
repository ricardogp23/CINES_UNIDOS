# Cines Unidos · Frontend (MVP)

Next.js (App Router) + TypeScript estricto + Tailwind. Consume la API FastAPI de `../app`.

## Requisitos

- Node.js 20+ (probado con 24.x)
- Backend activo en `http://localhost:8000` (`.\venv\Scripts\uvicorn.exe app.main:app --reload` desde la raíz)
- Usuario inicial: `admin@cines.local` / `Admin123!` (`python scripts\seed_admin.py`)

## Ejecutar

```powershell
cd frontend
npm install
npm run dev
```

Abrir http://localhost:3000 → redirige a `/login`.

Otros scripts: `npm run typecheck`, `npm run build`, `npm start`.

## Configuración

`.env.local`:

```
NEXT_PUBLIC_API_URL=http://localhost:8000
```

El backend no expone CORS. En vez de modificarlo, `next.config.ts` reescribe `/backend/*` hacia
`NEXT_PUBLIC_API_URL`, así el navegador solo habla con el origen de Next.js. `lib/api.ts` llama a `/backend/v1/...`.

## Estructura

```
frontend/
├─ app/
│  ├─ layout.tsx              Layout raíz (fuente, AuthProvider)
│  ├─ page.tsx                Redirige a /incidencias
│  ├─ login/page.tsx          Formulario de acceso
│  └─ incidencias/
│     ├─ layout.tsx           Protección de ruta + Header
│     └─ page.tsx             Listado, filtros, reporte y cambio de estado
├─ components/                Header, Modal, Filtros, IncidenciaCard, EstadoBadge,
│                             ReportarIncidenciaModal, RequireAuth
├─ context/AuthContext.tsx    Sesión (único estado global)
├─ lib/
│  ├─ api.ts                  Cliente HTTP: token Bearer automático, 401 → /login
│  ├─ session.ts              Lectura/escritura de sesión, decodificación JWT
│  └─ format.ts               Etiquetas, matriz RBAC, formato de fecha dd/MM/yyyy
└─ types/index.ts             Interfaces espejo de los schemas Pydantic
```

## RBAC en la UI

| Acción | Roles |
|---|---|
| Ver listado | Cualquier usuario autenticado |
| Reportar incidencia | acomodador, supervisor, gerente |
| Cambiar estado (abierta → en proceso → cerrada) | supervisor, gerente |

La UI solo oculta controles; la autorización real la aplica el backend (403).

## Seguridad: token en localStorage (solo MVP)

El JWT se guarda en `localStorage` por simplicidad. **En producción debe moverse a una cookie
`httpOnly; Secure; SameSite=Strict` emitida por el backend**, porque cualquier XSS puede leer
`localStorage`. Ese cambio requiere: endpoint de login que haga `Set-Cookie`, lectura del token desde
la cookie en `get_current_user`, protección CSRF y endpoint de logout que invalide la cookie.
