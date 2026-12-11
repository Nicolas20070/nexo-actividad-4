export class EvaluacionPonderada {
  #pesos;
  #notas;

  constructor(pesos, notas) {
    if (!Array.isArray(pesos) || !Array.isArray(notas) ||
        pesos.length !== 5 || notas.length !== 5) {
      throw new Error('La evaluación requiere cinco criterios.');
    }

    this.#pesos = [...pesos];
    this.#notas = [...notas];
    const total = this.#pesos.reduce((suma, peso) => suma + peso, 0);
    if (this.#pesos.some(p => !Number.isFinite(p) || p < 0 || p > 100)
        || Math.abs(total - 100) > 0.0001) {
      throw new Error('Las ponderaciones deben sumar 100 %.');
    }
    if (this.#notas.some(n => !Number.isFinite(n) || n < 1 || n > 5)) {
      throw new Error('Las notas deben estar entre 1 y 5.');
    }
  }

  get puntaje() {
    const suma = this.#pesos.reduce(
      (acumulado, peso, i) => acumulado + peso * this.#notas[i], 0
    );
    return Math.round(suma / 5 * 100) / 100;
  }
}
