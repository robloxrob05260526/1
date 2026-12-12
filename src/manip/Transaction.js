// 預覽交易：操作會立刻套用到世界上（即時預覽），玩家可以「確認」保留，或「取消」完整還原。
export class TransactionManager {
  constructor(bus) {
    this.bus = bus;
    this.current = null;
  }

  /** key 相同時沿用同一筆交易（連續拖曳滑桿只算一次）。 */
  begin(key, label, revert) {
    if (this.current && this.current.key === key) return this.current;
    if (this.current) this.commit();
    this.current = { key, label, revert };
    this.bus.emit('tx:changed', this.current);
    return this.current;
  }

  commit() {
    if (!this.current) return;
    const c = this.current;
    this.current = null;
    c.onCommit?.();
    this.bus.emit('tx:changed', null);
    this.bus.emit('sfx', 'select');
  }

  cancel() {
    if (!this.current) return;
    const c = this.current;
    this.current = null;
    try {
      c.revert();
    } catch (err) {
      console.error('還原失敗', err);
    }
    this.bus.emit('tx:changed', null);
    this.bus.emit('sfx', 'deselect');
  }
}
