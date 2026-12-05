# Pruebas de Celaje en iPhone

Pruebas automáticas de [celaje.app](https://celaje.app) en el Safari de iPhone, con el simulador oficial de Apple, en un
Mac de GitHub Actions.

Este repositorio solo tiene el guion de las pruebas: abre la web como cualquier visitante, la recorre y guarda capturas.
No contiene el código de Celaje ni ninguna clave.

- `.github/workflows/pruebas.yml`: enciende el Mac, arranca el simulador y guarda las capturas (7 días).
- `prueba.mjs`: el guion (abrir, tocar las pestañas, abrir Ajustes → Widgets, apuntar errores).

Se lanza a mano:

```
gh workflow run pruebas.yml -f dispositivo="iPhone 16" -f pruebas=inicio,pestanas,widgets
```
