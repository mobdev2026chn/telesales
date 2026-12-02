// Calendar popover button supporting optional quick ranges + custom From–To date range selection.
import { useState } from 'react';
import dayjs from 'dayjs';
import { Button, Popover } from '../../assets/antd';
import Icon from './Icon';
import DateField from './DateField';
import { normalizeCustomRange } from '../../utils/periods';

function fmtButtonDate(iso) {
  return iso ? dayjs(iso).format('DD MMM YYYY') : '';
}

function formatTriggerLabel({ rangeOptions, range, customDate, customFrom, customTo, placeholder }) {
  const norm = normalizeCustomRange(customFrom, customTo);
  if (norm.from && norm.to) {
    if (norm.from === norm.to) return fmtButtonDate(norm.from);
    const sameYear = norm.from.slice(0, 4) === norm.to.slice(0, 4);
    const fromText = sameYear ? dayjs(norm.from).format('DD MMM') : fmtButtonDate(norm.from);
    return `${fromText} → ${fmtButtonDate(norm.to)}`;
  }
  if (customDate) return fmtButtonDate(customDate);
  if (rangeOptions?.length) {
    return (rangeOptions.find(o => o.value === range) || rangeOptions[0]).label;
  }
  return placeholder;
}

export default function RangeCalendarControl({
  id = 'rangeCalendarControl',
  rangeOptions = null,
  range = '',
  customDate = null,
  customFrom = '',
  customTo = '',
  placeholder = 'Pick a date',
  shape = 'default',
  placement = 'bottomRight',
  disableFuture = true,
  title = '',
  onSelectRange,
  onApplyCustomRange,
  onClear,
}) {
  const [open, setOpen] = useState(false);
  const [fromVal, setFromVal] = useState('');
  const [toVal, setToVal] = useState('');

  const norm = normalizeCustomRange(customFrom, customTo);
  const isCustomActive = Boolean(norm.from || customDate);

  const onOpenChange = (next) => {
    if (next) {
      if (norm.from && norm.to && norm.from !== norm.to) {
        setFromVal(norm.from);
        setToVal(norm.to);
      } else {
        setFromVal(norm.from || customDate || '');
        setToVal('');
      }
    }
    setOpen(next);
  };

  const activeLabel = formatTriggerLabel({
    rangeOptions,
    range,
    customDate,
    customFrom,
    customTo,
    placeholder,
  });

  const fromInputId = `${id}From`;
  const toInputId = `${id}To`;

  const content = (
    <div style={{ width: 290, display: 'flex', flexDirection: 'column', gap: 12 }}>
      {rangeOptions?.length > 0 && (
        <div>
          <div className="muted" style={{ fontSize: 'var(--ds-fs-xs)', fontWeight: 700, marginBottom: 6 }}>QUICK RANGES</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {rangeOptions.map(o => {
              const active = !isCustomActive && range === o.value;
              return (
                <Button
                  key={o.value}
                  size="small"
                  type={active ? 'primary' : 'default'}
                  onClick={() => {
                    setOpen(false);
                    onSelectRange?.(o.value);
                  }}
                >
                  {o.label}
                </Button>
              );
            })}
          </div>
        </div>
      )}

      <div
        style={{
          borderTop: rangeOptions?.length ? '1px solid var(--ds-border)' : 'none',
          paddingTop: rangeOptions?.length ? 10 : 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <div className="muted" style={{ fontSize: 'var(--ds-fs-xs)', fontWeight: 700 }}>CUSTOM DATE RANGE</div>
        <div>
          <label htmlFor={fromInputId} className="user-form-label">From date</label>
          <DateField id={fromInputId} value={fromVal} onChange={setFromVal} label="From date" disableFuture={disableFuture} />
        </div>
        <div>
          <label htmlFor={toInputId} className="user-form-label">To date</label>
          <DateField id={toInputId} value={toVal} onChange={setToVal} label="To date" disableFuture={disableFuture} />
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
          {(isCustomActive || fromVal || toVal) && (
            <Button
              size="small"
              onClick={() => {
                setFromVal('');
                setToVal('');
                setOpen(false);
                if (onClear) onClear();
                else onSelectRange?.(range || rangeOptions?.[0]?.value || 'today');
              }}
            >
              Clear
            </Button>
          )}
          <Button
            size="small"
            type="primary"
            disabled={!fromVal && !toVal}
            onClick={() => {
              const normalized = normalizeCustomRange(fromVal, toVal);
              if (!normalized.from) return;
              setOpen(false);
              onApplyCustomRange?.(normalized.from, normalized.to);
            }}
          >
            Apply
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <Popover open={open} onOpenChange={onOpenChange} content={content} trigger="click" placement={placement}>
      <Button
        id={id}
        shape={shape}
        title={title || undefined}
        icon={<Icon name="calendar" size="sm" />}
        className={isCustomActive ? 'btn-lime-ant' : ''}
      >
        {activeLabel}
      </Button>
    </Popover>
  );
}
