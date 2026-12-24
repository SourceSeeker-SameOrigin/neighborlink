const validRange = require('../../utils/date-range');
const months = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0'));
const days = Array.from({ length: 31 }, (_, index) => String(index + 1).padStart(2, '0'));

Component({
  properties: { value: { type: String, value: '' }, label: { type: String, value: '' },
    placeholder: { type: String, value: '请选择日期' }, disabled: { type: Boolean, value: false } },
  data: { open: false, year: '', monthIndex: 0, dayIndex: 0, months, days, error: '' },
  pageLifetimes: { hide() { this.setData({ open: false, error: '' }); } },
  methods: {
    openDate() {
      if (this.properties.disabled) return;
      const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
      const date = validRange(this.properties.value, this.properties.value) ? this.properties.value : today;
      const [year, month, day] = date.split('-');
      this.setData({ open: true, year, monthIndex: Number(month) - 1, dayIndex: Number(day) - 1, error: '' });
    },
    inputYear(event) { this.setData({ year: event.detail.value, error: '' }); },
    selectMonth(event) { this.setData({ monthIndex: Number(event.detail.value), error: '' }); },
    selectDay(event) { this.setData({ dayIndex: Number(event.detail.value), error: '' }); },
    cancelDate() { this.setData({ open: false, error: '' }); },
    confirmDate() {
      const year = this.data.year;
      if (!/^\d{1,4}$/.test(year) || Number(year) < 1) {
        this.setData({ error: '请填写有效的四位年份' }); return;
      }
      const value = `${year.padStart(4, '0')}-${months[this.data.monthIndex]}-${days[this.data.dayIndex]}`;
      if (!validRange(value, value)) { this.setData({ error: '该日期不存在，请重新选择' }); return; }
      this.setData({ open: false, error: '' });
      if (value !== this.properties.value) this.triggerEvent('change', { value });
    }
  }
});
