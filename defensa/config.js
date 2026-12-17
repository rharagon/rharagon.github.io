// Configuración de la votación "Defensa".
//
// apiUrl: URL de la aplicación web de Google Apps Script (termina en /exec).
//   Si está rellena, la votación usa el servidor: los votos se guardan en una
//   hoja de cálculo de Google compartida y todos ven los mismos resultados
//   (ver README.md).
//   Si está vacía (""), funciona en MODO LOCAL: los votos se guardan solo en
//   este navegador (localStorage) y no se comparten entre dispositivos.
window.DEFENSA_CONFIG = {
  apiUrl: ""
};
