// Add the shortest decimal representations of non-negative stored Numbers exactly.
export class DecimalSum {
  #coefficient = 0n;
  #scale = 0;

  add(value) {
    if (!Number.isFinite(value) || value < 0) throw Error('Invalid quantity');
    const [mantissa, exponent = '0'] = String(value).split('e');
    const [whole, fraction = ''] = mantissa.split('.');
    let coefficient = BigInt(whole + fraction);
    let scale = fraction.length - Number(exponent);
    if (scale < 0) { coefficient *= 10n ** BigInt(-scale); scale = 0; }
    if (scale > this.#scale) {
      this.#coefficient *= 10n ** BigInt(scale - this.#scale);
      this.#scale = scale;
    } else coefficient *= 10n ** BigInt(this.#scale - scale);
    this.#coefficient += coefficient;
  }

  toString() {
    if (this.#coefficient === 0n) return '0';
    const digits = this.#coefficient.toString().padStart(this.#scale + 1, '0');
    if (!this.#scale) return digits;
    return `${digits.slice(0, -this.#scale)}.${digits.slice(-this.#scale)}`.replace(/0+$/, '').replace(/\.$/, '');
  }
}
