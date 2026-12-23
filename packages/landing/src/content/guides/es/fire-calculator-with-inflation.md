---
title: Cómo usar una calculadora FIRE con inflación
description: Vea qué hace la inflación con su número y fecha FIRE, con ejemplos, y ajuste rentabilidad, inflación y gastos en el planificador de MoneyMatter.
published: 2026-12-23
related:
  - /features/fire-planner
  - /features/net-worth-tracker
  - /features/investment-tracking
docs:
  - label: Planificador FIRE
    href: https://docs.moneymatter.app/stats/fire-planner/
  - label: Cómo se calculan las estadísticas
    href: https://docs.moneymatter.app/stats/how-stats-are-calculated/
---

Gasta 60.000 al año y piensa retirar el 4 % de sus ahorros cada año cuando deje de trabajar. Su número FIRE es 60.000 ÷ 0,04 = 1.500.000. Pero no se va a jubilar este año, y dentro de 20 años con 60.000 no comprará lo mismo que ahora.

Esta guía muestra cuánto cambia eso su fecha y después cómo ajustar la inflación en el planificador FIRE de MoneyMatter. El planificador forma parte del plan Plus.

## Un objetivo, dos formas de escribirlo

Con una inflación del 3 % anual, el mismo nivel de vida cuesta más cada década, así que el objetivo crece con ella:

| Jubilación dentro de | Gasto anual entonces | Número FIRE entonces | En dinero de hoy |
| -------------------- | -------------------- | -------------------- | ---------------- |
| Hoy                  | 60.000               | 1.500.000            | 1.500.000        |
| 10 años              | 80.635               | 2.015.875            | 1.500.000        |
| 20 años              | 108.367              | 2.709.167            | 1.500.000        |
| 30 años              | 145.636              | 3.640.894            | 1.500.000        |

Las dos columnas de número FIRE describen la misma vida. MoneyMatter usa la última. Cuando el planificador dice 1,5 M, se refiere a 1,5 M de poder adquisitivo de hoy, que puede comparar con su alquiler y su compra del supermercado.

## El error que le quita años a su fecha

Un objetivo en dinero de hoy necesita una rentabilidad también en dinero de hoy. Esa es la rentabilidad real, es decir, el crecimiento después de la inflación:

**Rentabilidad real = (1 + rentabilidad) ÷ (1 + inflación) − 1**

Con una rentabilidad del 8 % y una inflación del 3 %, es 1,08 ÷ 1,03 − 1 = 4,85 %.

Supongamos que tiene 200.000 ahorrados y añade 2.000 al mes para llegar a 1.500.000:

- **Creciendo al 8 %, sin contar la inflación:** 16 años y 6 meses.
- **Creciendo al 4,85 %, después de la inflación:** 22 años y 1 mes.

El primer plan se adelanta más de 5 años. En esa fecha su cuenta mostraría 1.500.000, pero con ese dinero compraría lo que hoy compran unos 921.000. Con una tasa de retiro del 4 %, eso da para unos 36.800 al año en dinero de hoy, muy por debajo de los 60.000 con los que contaba.

Si usa otra calculadora, compruebe si pide la rentabilidad antes o después de la inflación. Si escribe 8 % en un campo que espera una rentabilidad real, obtendrá el primer resultado.

## Ajuste la inflación en el planificador

1. En la barra lateral, abra **Análisis** y después **FIRE**, dentro de **Inversiones**.
2. Busque **Rentabilidad anual (%)** en el panel **Supuestos**. En una pantalla estrecha, haga clic en **Ajustar supuestos** para abrirlo.
3. Elija de dónde sale su rentabilidad.

Su elección decide quién fija la tasa de inflación:

- **Un perfil de mercado predefinido**, como **S&P 500** o **Stock total mundial**. Lleva incorporada la inflación de EE. UU., del 3 %, y no puede cambiarla. La opción muestra las dos cifras, por ejemplo «4.9% real (8% nominal, 3% inflación estadounidense)».
- **Una de sus carteras**, con su propia rentabilidad anual hasta ahora. Usted fija la **Inflación** con un control deslizante del 0 % al 10 %.
- **Una rentabilidad personalizada**, del -10 % al 30 %, con el mismo control deslizante.

Introduzca la rentabilidad antes de la inflación. El planificador le descuenta la inflación, así que si la resta usted antes, se contaría dos veces.

![El planificador FIRE en una pantalla ancha, con el tiempo hasta FIRE, la barra de progreso, las tarjetas de tipos de FIRE, el gráfico de patrimonio neto y el panel «Assumptions» a la derecha](/img/landing/screenshots/features/stats/fire-planner-overview@2x.webp)

## ¿Y si no vive en EE. UU.?

Si sus precios suben a un ritmo distinto al estadounidense, elija una rentabilidad personalizada y ponga el control deslizante en la tasa de su país. Los perfiles predefinidos combinan las rentabilidades de EE. UU. y globales con la inflación estadounidense. El plan abarca décadas, así que un promedio a largo plazo encaja mejor que la cifra del año pasado.

Un punto importa más de lo que parece. Este es el mismo ejemplo, con 200.000 ahorrados, 2.000 al mes y una rentabilidad del 8 %:

| Inflación | Rentabilidad real | Tiempo hasta 1.500.000 en dinero de hoy |
| --------- | ----------------- | --------------------------------------- |
| 2 %       | 5,88 %            | 19 años y 10 meses                      |
| 3 %       | 4,85 %            | 22 años y 1 mes                         |
| 4 %       | 3,85 %            | 24 años y 11 meses                      |
| 5 %       | 2,86 %            | 28 años y 7 meses                       |

Nadie sabe qué fila le tocará. Pruebe un punto por encima y por debajo de su tasa y mire si podría vivir con la fecha más tardía.

## ¿Sube su aportación mensual con la inflación?

Sí, el planificador da por hecho que sube: trata la **Aportación mensual** como dinero de hoy. 2.000 al mes significa que ahora ahorra 2.000 y que cada año sube esa cifra con la inflación, algo que ocurre por sí solo si su sueldo sigue el ritmo y usted ahorra la misma parte de él.

Si programa una transferencia periódica de 2.000 y no la toca nunca, el ejemplo anterior tarda 24 años y 9 meses en lugar de 22 años y 1 mes. El planificador no tiene un ajuste para una aportación fija, así que introduzca un importe menor si la suya no va a crecer.

## Revise el gasto que hay detrás del objetivo

La inflación actúa sobre el gasto anual del que parte. En **Auto**, el planificador usa su gasto mensual medio × 12, calculado con sus últimos 12 meses completos como máximo. Necesita al menos 3.

Ese promedio incluye los pagos de préstamos e hipoteca. Si va a terminar de pagar la hipoteca antes de jubilarse, el plan financia una factura que no tendrá, y además la sube con la inflación. Añada su categoría a **No contabilizar como gasto**, junto con cualquier otra cosa que se acabe, como el cuidado de los hijos o los desplazamientos al trabajo. También puede escribir su propia cifra, a precios de hoy.

## ¿Por qué su patrimonio neto antiguo se ve más alto en el gráfico?

El gráfico convierte los saldos pasados a dinero de hoy para que encajen con la proyección. Con una inflación del 3 %, los 100.000 que tenía hace 10 años aparecen como unos 134.000. Sus cuentas conservan las cifras originales.

![El gráfico FIRE con una línea continua de patrimonio neto hasta hoy, una proyección discontinua con un rango sombreado y la línea del objetivo FIRE](/img/landing/screenshots/features/stats/fire-planner-chart@2x.webp)

## ¿Y si su rentabilidad no supera la inflación?

Fije una rentabilidad del 3 % con una inflación del 4 % y el planificador le avisa de que su saldo se reduce en dinero de hoy. Aún puede alcanzar un objetivo ahorrando, pero el crecimiento ya no ayuda, y el planificador no puede calcular Coast FIRE, que depende solo del crecimiento.

Puede que vea esto si guarda la mayor parte de sus ahorros en efectivo.

## ¿Qué deja fuera el planificador?

- **La inflación que cambia.** Usa una sola tasa para todo el plan. Unos años de inflación alta justo antes o después de jubilarse harían más daño de lo que sugiere el promedio.
- **Las rentabilidades que cambian.** También usa una sola rentabilidad para todos los años. El rango que aparece debajo de **Tiempo hasta FIRE** muestra su fecha con rentabilidades 2 puntos más altas o más bajas.
- **Impuestos, comisiones y pensiones.** Si una pensión pública va a cubrir parte de su gasto, el plan no lo sabe.

Tome la fecha como una estimación, no como asesoramiento financiero. Vuelva a revisarla cuando cambien su gasto, sus ahorros o la inflación de su país.
