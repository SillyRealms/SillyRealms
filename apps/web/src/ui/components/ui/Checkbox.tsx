import type {ComponentProps} from 'react';
import type {Switch} from './Switch.js';

export function Checkbox({id,label,checked,disabled,describedBy,onChange}:ComponentProps<typeof Switch>){
  return <label className="sr-checkbox">
    <input type="checkbox" id={id} checked={checked} disabled={disabled} aria-describedby={describedBy}
      onChange={event=>onChange(event.currentTarget.checked)}/>
    <span>{label}</span>
  </label>;
}
