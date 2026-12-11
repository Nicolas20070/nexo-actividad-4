const DIA_MS = 86_400_000;

export class Vencimiento {
  #dias;

  constructor(fecha, referencia) {
    const mediodiaUTC = valor => Date.parse(valor + 'T12:00:00Z');
    this.#dias = fecha
      ? Math.round((mediodiaUTC(fecha) - mediodiaUTC(referencia)) / DIA_MS)
      : null;
  }

  get dias() {
    return this.#dias;
  }

  clasificar(umbral = 60) {
    const dias = this.#dias;
    const estado = (label, tone) => ({ label, tone, days: dias });
    if (dias === null) return estado('Sin vencimiento', 'neutral');
    if (dias < 0) return estado('Vencido', 'danger');
    if (dias === 0) return estado('Vence hoy', 'danger');
    if (dias <= 30) return estado('Próximo a vencer', 'warning');
    if (dias <= umbral) return estado('Próximo a vencer', 'info');
    return estado('Vigente', 'success');
  }
}
