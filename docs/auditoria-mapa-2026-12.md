# Auditoría de la carga y el modelado del mapa (21/12/2026)

Pedida por Santiago: con el planeta 6 veces más grande, al acercarte a una montaña aparecen polígonos de a
poco. Lo que sigue sale de leer el código (`src/main.js`); **no lo pude ver en pantalla ni medir en el A34**.
Lo que es suposición está marcado.

## Cómo se arma el terreno hoy

- **Esfera de fondo:** icosaedro de 20 caras con 72 divisiones (51.842 vértices, índices de 16 bits).
  Con `PLANET_R` 21.900 m cada triángulo mide unos 320-360 m. Se calcula una vez al cargar.
- **Seis anillos de detalle** alrededor de la nave: celdas de 6, 12, 24, 48, 96 y 192 m (× `lodK`, que
  crece con la altura), 36 × 36 celdas cada uno. Alcance: 3.456 m × `lodK`. Cada anillo se corre de a dos
  celdas y se rearman como mucho dos por cuadro.
- La esfera de fondo se hunde 320 m adentro de 3.100-3.300 m (× `lodK`) para no asomar entre los anillos.

## Por qué aparecen polígonos (comprobado en el código)

1. **Detalle que se prende según el anillo.** `terrain()` suma octavas según el tamaño de celda que pregunta:
   la tercera cresta de las montañas sólo si la celda es de 64 m o menos, las dunas con 48 m o menos, las
   copas de árboles con 12 m o menos. La misma montaña tiene una forma en el anillo de 96 m y otra en el de
   48 m, y el cambio pasa a unos 860 m de la nave. **Arreglado en esta rama para las crestas** (ver abajo).
2. **Sin transición entre anillos.** Cada anillo dibuja con la mitad de celdas que el de adentro, y el paso
   de uno a otro es seco: cuando un anillo se corre, las cimas que caen entre muestras suben o bajan de golpe.
   Los anillos además se superponen (del borde 14 al 18 del de adentro) y gana el que queda más alto.
3. **Lejos de 3,3 km se ve la esfera de fondo**, con triángulos de 320 m: una cresta de 640 m de alto
   es un bulto. Al entrar al anillo de 192 m toma forma de golpe.
4. **El hundido de la esfera estaba centrado en la nave y no en el anillo.** El anillo grueso se corre de a
   384 m, así que de un lado terminaba en 3.264 m mientras la esfera recién quedaba entera en 3.300 m.
   **Arreglado en esta rama.**

## Lo que cambié en la rama actualizacion-diciembre

- **Crestas en todos los anillos:** la tercera cresta ya no depende del tamaño de celda. La esfera de fondo
  y las colisiones ya la tenían. Costo: un ruido más por muestra, sólo en montaña y volcán (estimado, no
  medido).
- **Hundido centrado en el anillo grueso:** sin costo.

## Lo que propongo, de más barato a más caro

| Arreglo | Qué resuelve | Costo en el teléfono |
|---|---|---|
| Transición suave entre anillos (geomorfismo en la franja de afuera de cada anillo) | El salto de forma al correrse un anillo (punto 2) | Sólo CPU al rearmar un anillo; nada en la GPU. Suposición: menos de 1 ms por anillo |
| Dunas que se desvanecen en vez de cortarse | Las dunas que aparecen a ~860 m | Ninguno |
| Rearme repartido al cambiar de ancla | Un tirón cada 1.800 m: hoy se rearman los seis anillos en un cuadro (~9.000 muestras) | Ninguno; hay que medir el tirón primero |
| Esfera de fondo más fina (72 → 128 divisiones, índices de 32 bits) | Montañas lejanas con forma (punto 3) | ~4 veces más vértices (unos 164.000) y más tiempo de carga. Suposición: 1-3 s más en el A34 |

## Modelado del relieve

- Las montañas son crestas de ruido (tres octavas) con un tope de 820 m. Se puede ganar forma con ruido
  deformado o una erosión aproximada por pendiente, que da valles y laderas más creíbles. Cada octava nueva
  es un ruido más por muestra en el rearme de los anillos.
- Las texturas del terreno las hace otra persona: nada de esto las toca.

## Transición suave entre anillos (21/12, en la rama)

Cada vértice de un anillo guarda cuánto le falta para tener la forma del anillo de celdas el doble de grandes
(atributo `aMorph`), y el shader del suelo lo acomoda según la distancia horizontal a la nave, entre 11 y 14
celdas. Como depende de la nave y no de la grilla, cuando un anillo se corre no cambia nada de golpe. Pasadas
las 16 celdas el anillo fino baja 0,25 de celda para que, donde se pisa con el grueso, se vea el grueso.

Medido aquí (calidad baja, render por software, 60 s de vuelo recto a 120 m y a 700 m sobre el suelo), el
salto de altura visible cuando un anillo se corre, mediana del peor punto por corrimiento:

| Anillo (celda) | Antes | Ahora |
|---|---|---|
| 96 m, a 120 m de altura | 74 m | 19 m |
| 48 m, a 120 m | 27 m | 10 m |
| 24 m, a 120 m | 9,4 m | 5,2 m |
| 6 m, a 120 m | 0,6 m | 1,4 m |
| 192 m, a 700 m | 77 m | 38 m |
| 96 m, a 700 m | 75 m | 20 m |

Lo que no arregla: el cambio de aspecto de la montaña entre 4,5 y 3,3 km (es el alcance de los anillos y la
esfera de fondo, otra causa). Efecto secundario: la franja de 11 a 16 celdas de cada anillo dibuja la forma del
anillo grueso, así que a media distancia las crestas se ven algo más lisas. Las normales (la luz) no se acomodan.
