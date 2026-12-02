-- =====================================================
--  Base de datos de Hortensín, la maceta inteligente (MySQL)
--  5 tablas: maceta, lectura, dato_curioso, carta y riego.
--    carta.leida    -> para saber qué cartas no has leído
--    carta.dato_id  -> el dato curioso que trae cada carta
--    riego.estado   -> pendiente / en_curso / terminado (los 4 pasos del riego)
--  No hace falta correrla: al hacer `npm start`, la API crea
--  la base y las tablas solas si no existen.
-- =====================================================

CREATE DATABASE IF NOT EXISTS hortensin;
USE hortensin;

CREATE TABLE IF NOT EXISTS maceta (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(50) NOT NULL
);

CREATE TABLE IF NOT EXISTS lectura (
    id INT AUTO_INCREMENT PRIMARY KEY,
    maceta_id INT NOT NULL,
    fecha_hora DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    temperatura_c DECIMAL(5,2),
    humedad_aire_pct DECIMAL(5,2),
    humedad_suelo_indice DECIMAL(5,2),
    FOREIGN KEY (maceta_id) REFERENCES maceta(id)
);

CREATE TABLE IF NOT EXISTS dato_curioso (
    id INT AUTO_INCREMENT PRIMARY KEY,
    emoji VARCHAR(10),
    texto VARCHAR(255) NOT NULL
);

CREATE TABLE IF NOT EXISTS carta (
    id INT AUTO_INCREMENT PRIMARY KEY,
    lectura_id INT NOT NULL,
    dato_id INT,                        -- el dato curioso que acompaña a la carta
    tipo VARCHAR(20) NOT NULL,          -- aviso | automatico | resultado
    mensaje TEXT,                       -- 1a línea: título, resto: cuerpo
    fecha_hora DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    leida BOOLEAN NOT NULL DEFAULT FALSE,
    FOREIGN KEY (lectura_id) REFERENCES lectura(id),
    FOREIGN KEY (dato_id) REFERENCES dato_curioso(id)
);

CREATE TABLE IF NOT EXISTS riego (
    id INT AUTO_INCREMENT PRIMARY KEY,
    maceta_id INT NOT NULL,
    carta_id INT,                       -- la carta de aviso que lo pidió (si hubo)
    inicio DATETIME NOT NULL,
    fin DATETIME,
    origen VARCHAR(20) NOT NULL,        -- carta | automatico
    humedad_antes DECIMAL(5,2),
    humedad_despues DECIMAL(5,2),
    resultado VARCHAR(100),
    estado VARCHAR(20) NOT NULL DEFAULT 'terminado',
    FOREIGN KEY (maceta_id) REFERENCES maceta(id),
    FOREIGN KEY (carta_id) REFERENCES carta(id)
);

INSERT INTO maceta (id, nombre)
SELECT 1, 'Hortensín' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM maceta WHERE id = 1);

-- 50 datos curiosos (solo se insertan si la tabla está vacía)
INSERT INTO dato_curioso (emoji, texto)
SELECT * FROM (
SELECT '🌸' AS emoji, 'Las hortensias cambian de color según la tierra: salen azules en suelo ácido y rosas en suelo alcalino.' AS texto
  UNION ALL SELECT '🦈', 'Los tiburones existen desde antes que los árboles: llevan unos 450 millones de años en la Tierra y los árboles, unos 385.'
  UNION ALL SELECT '🌳', 'Hay unos 3 billones de árboles en la Tierra, muchos más que estrellas en la Vía Láctea.'
  UNION ALL SELECT '💻', 'El primer mensaje enviado por internet, en 1969, fue "LO": el sistema se cayó cuando iban a escribir "LOGIN".'
  UNION ALL SELECT '🦎', 'El ajolote puede regenerar patas, cola y hasta partes de su corazón y de su cerebro.'
  UNION ALL SELECT '🦦', 'Las nutrias marinas se toman de las patas al dormir para que la corriente no las separe.'
  UNION ALL SELECT '🌙', 'La Luna se aleja de la Tierra unos 3.8 cm cada año.'
  UNION ALL SELECT '🪐', 'En Venus un día dura más que un año: tarda 243 días en girar sobre sí mismo y 225 en darle la vuelta al Sol.'
  UNION ALL SELECT '🍌', 'Los plátanos son ligeramente radiactivos por el potasio que contienen.'
  UNION ALL SELECT '🍓', 'Para la botánica, el plátano es una baya y la fresa no.'
  UNION ALL SELECT '🦒', 'Las jirafas tienen 7 vértebras en el cuello, las mismas que tú.'
  UNION ALL SELECT '🔊', 'El sonido viaja unas 4 veces más rápido en el agua que en el aire.'
  UNION ALL SELECT '⚡', 'Un rayo calienta el aire a unos 30,000 °C, cinco veces más que la superficie del Sol.'
  UNION ALL SELECT '🌟', 'Una cucharadita de una estrella de neutrones pesaría unos mil millones de toneladas.'
  UNION ALL SELECT '🌽', 'El maíz se domesticó en México hace unos 9,000 años a partir de una planta silvestre llamada teocintle.'
  UNION ALL SELECT '🍫', 'Los mexicas usaban granos de cacao como moneda.'
  UNION ALL SELECT '🧩', 'Un cubo Rubik tiene más de 43 trillones de combinaciones posibles.'
  UNION ALL SELECT '🐦', 'Los colibríes pueden volar hacia atrás.'
  UNION ALL SELECT '💓', 'El corazón de un colibrí puede latir más de 1,000 veces por minuto.'
  UNION ALL SELECT '🍃', 'Las hojas tienen miles de poros diminutos llamados estomas, por donde la planta respira y suelta agua.'
  UNION ALL SELECT '🌻', 'Los girasoles jóvenes siguen al Sol durante el día y en la noche regresan a mirar al este.'
  UNION ALL SELECT '🐝', 'Las abejas se comunican bailando: el baile indica la dirección y la distancia de las flores.'
  UNION ALL SELECT '🧠', 'Tu cerebro pesa cerca del 2 % de tu cuerpo, pero usa alrededor del 20 % de tu energía.'
  UNION ALL SELECT '🐨', 'Los koalas duermen hasta 20 horas al día.'
  UNION ALL SELECT '💧', 'Parte del agua que tomas es más antigua que el Sol.'
  UNION ALL SELECT '🌵', 'Algunos cactus, como el saguaro, pueden vivir más de 150 años.'
  UNION ALL SELECT '💎', 'En Júpiter y Saturno podrían llover diamantes.'
  UNION ALL SELECT '🛁', 'Saturno es tan poco denso que flotaría en una bañera gigante.'
  UNION ALL SELECT '☁️', 'Una nube esponjosa normal puede pesar unas 500 toneladas.'
  UNION ALL SELECT '🐙', 'Los pulpos tienen tres corazones y sangre azul.'
  UNION ALL SELECT '⭐', 'Las estrellas de mar no tienen cerebro.'
  UNION ALL SELECT '🐴', 'En los caballitos de mar, el que se embaraza es el macho.'
  UNION ALL SELECT '🦋', 'Las mariposas monarca vuelan unos 4,000 km desde Canadá hasta Michoacán para pasar el invierno.'
  UNION ALL SELECT '🏵️', 'El cempasúchil es originario de México y ya se usaba antes de la llegada de los españoles.'
  UNION ALL SELECT '📶', 'El ESP32 tiene Wi-Fi y Bluetooth en un chip más pequeño que una uña.'
  UNION ALL SELECT '🖥️', 'ENIAC, una de las primeras computadoras, pesaba unas 27 toneladas.'
  UNION ALL SELECT '🐛', 'En 1947 encontraron una polilla atorada en una computadora y la anotaron como el primer "bug" real.'
  UNION ALL SELECT '🤖', 'La palabra "robot" viene del checo "robota", que significa trabajo forzado.'
  UNION ALL SELECT '📡', '"Wi-Fi" no significa nada: el nombre lo inventó una agencia de publicidad.'
  UNION ALL SELECT '🐱', 'Los gatos no pueden saborear lo dulce.'
  UNION ALL SELECT '🐬', 'Los delfines duermen con la mitad del cerebro a la vez; la otra mitad se queda alerta.'
  UNION ALL SELECT '🌲', 'Los árboles de un bosque se pasan nutrientes por medio de hongos que conectan sus raíces.'
  UNION ALL SELECT '🥑', 'La palabra "aguacate" viene del náhuatl "ahuacatl".'
  UNION ALL SELECT '🍅', 'Cuando el tomate llegó a Europa, mucha gente creía que era venenoso.'
  UNION ALL SELECT '🐜', 'Algunas hormigas pueden cargar hasta 50 veces su propio peso.'
  UNION ALL SELECT '🦩', 'Los flamencos son rosas por los pigmentos de los camarones y algas que comen.'
  UNION ALL SELECT '🌴', 'En Israel germinó una palmera a partir de una semilla de unos 2,000 años.'
  UNION ALL SELECT '🍂', 'En otoño las hojas no se pintan: dejan de producir clorofila y se ven colores que ya tenían escondidos.'
  UNION ALL SELECT '🌊', 'La planta más grande del mundo es una pradera marina en Australia de unos 180 km de largo.'
  UNION ALL SELECT '🍄', 'El ser vivo más grande conocido es un hongo en Oregón que ocupa casi 10 km² bajo tierra.'
) AS datos
WHERE NOT EXISTS (SELECT 1 FROM dato_curioso);
