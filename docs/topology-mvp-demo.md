# Topologia de demostracion del MVP

Carga mediante la API HU-006, con el Backend iniciado y sus migraciones aplicadas:

```powershell
node scripts/seed-topology-mvp.cjs
# Para otro servidor (URL base, incluido /api/v1):
node scripts/seed-topology-mvp.cjs http://localhost:3000/api/v1
```

El script usa PORT del .env por defecto, comprueba los recursos existentes y
omite altas identicas al repetirlo. Si encuentra un ID con configuracion diferente,
se detiene. Las altas HTTP son independientes: si una falla, las anteriores quedan
persistidas y se puede repetir el comando tras resolver la causa.

Reutiliza esp32-lab-01 y esp32-test-001, ambos registrados en laboratorio-b.
No registra equipos ficticios ni modifica el estado de los ESP32.

El escenario contiene 3 segmentos, 4 activos de ejemplo, 2 ESP32 y 8 relaciones:

- laboratorio-b: sondas existentes en 192.168.10.0/24.
- mvp-demo-servicios: web, DNS y SSH de ejemplo en 192.0.2.0/24.
- mvp-demo-gestion: representacion del Backend NetGuard en 198.51.100.0/24.
- AUDITS: objetivos de auditoria declarados para cada ESP32.
- REPORTS_TO: flujo conceptual hacia el Backend.
- DEMO_ROUTES_TO: rutas ilustrativas entre segmentos.

Los activos marcados DEMO y sus direcciones son ilustrativos: no son servicios
desplegados ni destinos verificados. Las relaciones no configuran rutas, MQTT,
casos de prueba ni ejecutan auditorias. El objetivo es mostrar el alcance visual
del MVP: sondas distribuidas, objetivos auditables y centralizacion de evidencias.
Para una demostracion de ejecucion real se necesitan destinos accesibles y ESP32
conectados, y configurar los casos de prueba por su flujo correspondiente.

El Front consulta GET /api/v1/topology y dibuja nodes y edges. La pertenencia
se expresa en segmentId; no hay enlaces de pertenencia automaticos. Los segmentos
y activos tienen status null. Los ESP32 mantienen su estado operativo real; al
cargar este escenario ambos estaban INACTIVE.

Los IDs de los destinos son mvp-demo-web, mvp-demo-dns y mvp-demo-ssh.
Para correlacionar auditorias sin ambiguedad se pueden usar los targetId
ASSET:mvp-demo-web, ASSET:mvp-demo-dns y ASSET:mvp-demo-ssh.
