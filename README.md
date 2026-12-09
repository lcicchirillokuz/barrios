# BARRIOS · Bienes raíces argentinos (v0.3)

Juego online en 3D low-poly: cada jugador es dueño de una inmobiliaria y **toda Argentina está en venta**, dividida en unas **9.000 parcelas cuadradas** (contorno real del país, con Malvinas).
Hecho solo con **JavaScript, HTML, CSS y Three.js** (el servidor también es JavaScript, con Node.js).

## Cómo correrlo (Windows)
1. Instalá Node.js LTS desde https://nodejs.org
2. Descomprimí el zip, abrí la carpeta `barrios`, escribí `cmd` en la barra de direcciones y Enter.
3. En la consola:
   ```
   set "ADMIN_EMAIL=tu-cuenta-de-Google@gmail.com"
   npm install
   npm start
   ```
4. Abrí http://localhost:3000

La partida se guarda en Postgres si existe `DATABASE_URL` (Neon); si no, en `data/partida.json`.

### Jugar con amigos
- **Mismo wifi:** con `npm start` corriendo, escribí `ipconfig` en otra consola, copiá la "Dirección IPv4" y tus amigos abren `http://ESA-IP:3000`. Si Windows pregunta por el firewall, permití Node.
- **Por internet:** subí la carpeta a GitHub y creá un "Web Service" gratis en https://render.com (build `npm install`, start `npm start`). Todos entran al link que te da Render.

### Inicio y administración
- La partida queda pausada hasta que el administrador pulse **Iniciar partida**. El permiso se asigna a una cuenta Google configurando la variable de entorno `ADMIN_EMAIL` en el servidor (en Render: **Environment**). No se guarda ninguna contraseña en el código. Para usar esta función, no actives `ALLOW_GUESTS=1`.
- La primera subasta abre después de 1 hora de juego; las siguientes, cada 100 minutos. Tras iniciar, la cuenta administradora no recibe otros controles administrativos.
- Para girar la cámara, arrastrá con el botón izquierdo; el botón derecho mueve la vista y la rueda cambia el zoom.

## Novedades v0.3
- **Gráficos:** cielo con degradé, mar animado con olas, árboles low-poly según la región (selva en el NEA, pinos en la cordillera, cactus en Cuyo) que se talan al construir, nubes que pasan y dan sombra, construcciones que "crecen" al aparecer y mejor iluminación.
- **Bolsa de valores (botón 📈 Bolsa):** acciones de cada ciudad y **cada inmobiliaria cotiza 1.000 acciones**. El precio sigue el patrimonio y la renta del dueño, así que cada decisión lo mueve; comprar sube el precio y vender lo baja. Los accionistas cobran dividendos (12% de la renta, proporcional). Máximo 400 acciones de una misma inmobiliaria.
- **Gráficos de mercado:** evolución con escala, mínimos y máximos, variación reciente e indicadores de tendencias principales para ciudades e inmobiliarias.
- **Inicio de sesión con Google:** en el servidor online hace falta entrar con Google; tu inmobiliaria queda atada a tu cuenta. En tu compu podés jugar como invitado con `ALLOW_GUESTS=1`.
- **Guardado permanente:** si existe la variable `DATABASE_URL` (Postgres, por ejemplo Neon gratis) la partida se guarda ahí cada 20 s y al apagarse; si no, en `data/partida.json`.

## Cómo se juega
- Ganás **$1 por segundo** mientras estás conectado. Arrancás con $300. Todas las parcelas empiezan vacías.
- Cada parcela es **rural**, **urbana** o **céntrica** según qué tan cerca está del centro de una ciudad. Las ciudades grandes ocupan más casillas (Buenos Aires ~100, Formosa ~10).
- Comprás la parcela y después construís. Las construcciones rinden por segundo, aunque estés desconectado.

| Construcción | Dónde | Cualidad |
|---|---|---|
| 🌾 Campo | Rural | +12% por cada campo tuyo pegado (máx. +48%). Sensible a sequías y cosechas récord. |
| 🍇 Viñedo | Rural en Cuyo, NOA o Patagonia | Añejamiento: rinde +3% por minuto, hasta ×3. |
| 🏠 Casa | Urbana o céntrica | Estable: no depende del mercado. |
| 🍺 Bar | Urbana o céntrica | +15% por cada casa, edificio, oficina u hotel vecino. |
| 🏭 Fábrica | Rural o urbana | Rinde mucho, pero baja 15% la renta de construcciones ajenas pegadas. |
| 🏢 Edificio | Solo céntrica | Valoriza la ciudad el doble al construirlo. |
| 🏙️ Oficinas | Solo céntrica | Renta × índice² de la ciudad: gana mucho en auge, sufre en crisis. |
| 🏨 Hotel | Ciudades turísticas | ×3 en temporada alta, ×0,6 fuera de temporada. |

- **Mejoras:** hasta ★★★, +40% de renta cada una.
- **Temporadas:** cada 3 minutos cambia verano ↔ invierno (la costa y el sur en verano; la nieve y el norte en invierno).
- **Mercado por ciudad:** cada ciudad tiene un índice. Comprar, construir y comprar cuotas lo sube; vender lo baja. Las noticias lo sacuden. En la barra de abajo comprás y vendés **cuotas** de cada ciudad para especular.
- **Ofertas entre jugadores:** ofrecé tus parcelas u ofertá por las de otros.
- **Subastas especiales:** hay 17 locaciones turísticas y un terreno ferroviario por ciudad. La puja sube al menos $1.000 o un 5%; tras 10 segundos sin nuevas ofertas se adjudica. El hotel especial cuesta $250.000 y la vía férrea $50.000 para construir; las pujas quedan reservadas y se devuelven si te superan.
- Ranking por patrimonio: efectivo + parcelas + cuotas.

**Controles:** arrastrar = mover · clic derecho = girar · rueda = zoom · WASD/flechas · clic en el minimapa para viajar · Esc para cerrar el panel.

**v0.3:** tendencias de mercado de ~10% cada 10 min, burbujas, eventos temporales por tipo y región, cuotas con precio que se mueve al operar (2% de comisión al vender), y final con podio 10 min después de llenarse el mapa (`FILL_TO_END` y `EXTRA_SECONDS` en `game.js`).

## Archivos
- `server.js` – servidor web + WebSocket + login con Google
- `storage.js` – guardado en Postgres o en archivo
- `game.js` – reglas, economía, construcciones y mercado (el balance está arriba de todo)
- `map.js` + `argentina.json` – genera la grilla de Argentina y las ciudades (con `LAT_STEP` cambiás el tamaño de parcela)
- `index.html` + `style.css` – página · `world.js` – mundo 3D · `main.js` – conexión e interfaz
