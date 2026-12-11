import test from 'node:test';
import assert from 'node:assert/strict';
import { EvaluacionPonderada } from '../server/modelo/evaluacion-ponderada.mjs';
import { Vencimiento } from '../server/modelo/vencimiento.mjs';

test('La evaluación conserva los valores con los que se construyó', () => {
  const pesos = [30, 25, 20, 15, 10];
  const notas = [4, 5, 4, 3, 4];
  const evaluacion = new EvaluacionPonderada(pesos, notas);
  pesos[0] = 0;
  notas[1] = 1;
  assert.equal(evaluacion.puntaje, 82);
});

test('El modelo rechaza pesos o notas no finitos y criterios ausentes', () => {
  const pesos = [30, 25, 20, 15, 10];
  assert.throws(() => new EvaluacionPonderada(pesos, [NaN, 5, 4, 3, 4]));
  assert.throws(() => new EvaluacionPonderada([NaN, 25, 20, 15, 10], [4, 5, 4, 3, 4]));
  assert.throws(() => new EvaluacionPonderada(pesos, Array(5)));
});

test('Una fecha ausente conserva un estado distinto de una fecha vencida', () => {
  const sinFecha = new Vencimiento(null, '2026-12-11');
  assert.equal(sinFecha.dias, null);
  assert.equal(sinFecha.clasificar().label, 'Sin vencimiento');
  const vencido = new Vencimiento('2026-12-10', '2026-12-11');
  assert.equal(vencido.dias, -1);
  assert.equal(vencido.clasificar().label, 'Vencido');
});
