# NetGuardESPClient

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 22.1.7.

## Development server

To start a local development server, run:

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Vitest](https://vitest.dev/) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.


## Formulario de infraestructura y demostración web

Ejecutar `npm start` y abrir http://127.0.0.1:4200/login (también localhost:4200).
Pulsar **Explorar formulario sin credenciales →**. Abre Topología en modo demostración, sin token ni peticiones al backend. El modo dura la sesión de esa pestaña y se puede cerrar con Cerrar sesión. Las otras secciones requieren el backend; esta demostración se centra en el formulario.

En **+ Nueva infraestructura** se capturan nombre, alias, Servidor/Host, acción y configuración JSON (host, dirIp, mask, gateway y propiedades adicionales). Se valida JSON estricto, IPv4, máscara contigua y alias duplicado por infraestructura. El payload puede copiarse o consultarse; los borradores se conservan en localStorage de este navegador y origen, separados entre demostración y usuario. Los equipos se agrupan en el mapa y en los selectores de inspección/destino. La pertenencia local no representa conectividad física descubierta.

Solo front: no se implementó `/register/infra` ni almacenamiento remoto. `REGISTER_INFRA`, `config.infraestructura` y `config.tipoNodo` son propuestas pendientes de acordar con el equipo. El registro permanece local y la interfaz lo indica. Los TypeScript modificados contienen lógica del cliente, no backend.

Verificación: `npm run build` y `npm test -- --watch=false`. Se probaron en navegador la entrada sin credenciales, apertura del modal, rechazo de JSON inválido, guardado y persistencia tras recargar.


## NG-Edge · frontend preparado

Consulta la [guía completa de NG-Edge](../docs/ng-edge/README.md) para los nuevos flujos web y Android, demostración local, contratos propuestos y dependencias del backend. La nueva sección web está en `/edge`.
