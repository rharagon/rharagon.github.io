# Defensa · Votación cerrada 🟡👻

Sistema de votación para elegir el día de la defensa, con estética Pac-Man.
Se publica en **https://rharagon.github.io/defensa/** como parte de este
repositorio (GitHub Pages, Jekyll).

## Qué hace

- **Acceso cerrado** a las 6 personas invitadas (lista en `app.js` y, en modo
  servidor, también en `backend/Code.gs`): cada persona **pulsa su nombre** y
  después **confirma su identidad escribiendo su correo**, que debe coincidir
  con el que tenemos registrado para ella.
- **Voto múltiple**: cada persona marca todos los días que le vienen bien:
  - 29 de enero (viernes)
  - 3 de febrero (miércoles)
  - 5 de febrero (viernes)
  - 8 de febrero (lunes)
- **Voto a nombre de quien entra**: se puede volver a entrar y cambiar el voto.
- **Resultados** en directo con barras y nombres (botón «🏆 Resultados» o
  `#resultados`).
- **Diseño**: Pac-Man que abre y cierra la boca, fantasmas de colores, puntos
  luminosos, confeti al votar. Se adapta a móvil y respeta
  `prefers-reduced-motion`.

## Archivos

```
defensa/
├── index.html        # estructura de la página
├── style.css         # tema Pac-Man (animaciones, tarjetas, resultados…)
├── app.js            # lógica: invitados, fechas, votos, resultados, confeti
├── config.js         # apiUrl: "" = modo local · URL /exec = modo servidor
├── favicon.svg
├── backend/
│   └── Code.gs       # backend opcional para Google Apps Script
└── README.md
```

## Dos modos

| | Modo local (por defecto) | Modo servidor |
|---|---|---|
| `config.js` → `apiUrl` | `""` | URL `/exec` de Apps Script |
| Acceso | pulsas tu nombre y escribes tu correo | igual; el servidor revalida el correo contra la lista |
| Dónde se guarda el voto | solo en tu navegador (`localStorage`) | en una hoja de Google compartida |
| Resultados | solo los votos de ese navegador | los de todas las personas |

El modo local funciona nada más publicar la página, pero **los votos no se
comparten** entre dispositivos y la confirmación por correo es solo una
comprobación en el navegador (el código es público). Para una votación real
entre varias personas usa el **modo servidor**.

## Confirmación de identidad

1. En la lista de invitados, la persona pulsa **su nombre** (las tarjetas
   muestran solo el nombre, no el correo).
2. Se abre un panel que pide **escribir su correo electrónico**.
3. Se compara (sin distinguir mayúsculas ni espacios) con el correo registrado
   para esa persona en `VOTERS` (`app.js`). Si no coincide, se muestra un error
   y no se entra; si coincide, se abre la votación.

## Poner en marcha el modo servidor (una vez)

1. Crea una hoja de cálculo de Google nueva, por ejemplo **«Votación defensa»**.
2. En la hoja: **Extensiones → Apps Script**. Borra el contenido del editor y
   pega el archivo [`backend/Code.gs`](backend/Code.gs).
3. En el editor, elige la función **`setup`** y pulsa **Ejecutar**. Autoriza los
   permisos cuando te los pida (hojas de cálculo). Se creará la pestaña
   **Votos**.
4. Pulsa **Implementar → Nueva implementación → Aplicación web**:
   - **Ejecutar como:** Yo
   - **Quién puede acceder:** Cualquier persona
   - Implementar y copia la URL que termina en **`/exec`**.
5. Pega esa URL en `defensa/config.js`:

   ```js
   window.DEFENSA_CONFIG = {
     apiUrl: "https://script.google.com/macros/s/AKfycb…/exec"
   };
   ```

6. Haz commit y push a `master`. GitHub Pages reconstruye solo el sitio en un
   par de minutos.

Cada vez que cambies `Code.gs`, crea una **nueva versión** de la implementación
(Implementar → Gestionar implementaciones → editar → Nueva versión) para que
los cambios se apliquen a la misma URL `/exec`.

### Qué guarda

- Pestaña **Votos**: `Email`, `Fechas` (lista JSON de ids, p. ej.
  `["ene29","feb5"]`; así Google Sheets no convierte una fecha suelta como
  `ene29` en una fecha de calendario) y `Actualizado`. Si en la hoja hay votos
  antiguos con fechas convertidas por Sheets, la web y el script los siguen
  interpretando correctamente.

### Seguridad (lo que sí y lo que no)

- El acceso queda restringido a los 6 nombres de la lista y exige escribir el
  correo registrado para la persona seleccionada. No se envía ningún correo ni
  se comprueba que quien escribe el correo controle esa bandeja: es una
  confirmación de identidad, no una autenticación fuerte.
- En modo servidor, los votos los escribe únicamente el servidor (Apps Script),
  que revalida que el correo esté en `ALLOWED`; la web nunca escribe
  directamente en la hoja.
- Los **resultados** son públicos para cualquiera que abra `/defensa/`: solo
  muestran nombre y días marcados. Si quieres ocultarlos, dilo y se protege esa
  vista.
- La lista de invitados no es secreta: es un directorio de correos
  institucionales.

## Personalizar

- **Invitados** (nombre, correo, color del fantasma): array `VOTERS` en
  `app.js`. En modo servidor, mantén sincronizada la lista `ALLOWED` de
  `backend/Code.gs`.
- **Fechas**: array `DATES` en `app.js` (id, día, mes, día de la semana, color)
  y lista `DATES` de `Code.gs`.
- **Colores y animaciones**: variables al inicio de `style.css`.

## Probar en local

Desde la raíz del repositorio:

```bash
python -m http.server 8000
```

y abre <http://localhost:8000/defensa/>.
