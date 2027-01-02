import {createElement,type ButtonHTMLAttributes,type Ref,type TextareaHTMLAttributes,type HTMLAttributes,
  type InputHTMLAttributes,type ReactElement,type ReactNode} from 'react';
import {useRuntime} from './runtime.js';

export type ButtonProps=ButtonHTMLAttributes<HTMLButtonElement> & {
  ref?:Ref<HTMLButtonElement>;
  variant?:'primary'|'secondary'|'ghost'|'text';
  intent?:'neutral'|'danger';
  size?:'compact'|'standard'|'prominent';
  icon?:ReactNode;
  loading?:boolean;
};
export type IconButtonProps=ButtonProps & {'aria-label':string;inset?:boolean};
export type RowButtonProps=ButtonHTMLAttributes<HTMLButtonElement>;
export type FieldProps={
  label:string;
  description?:string;
  error?:string|undefined;
  children:ReactElement<{id?:string;'aria-describedby'?:string|undefined;'aria-invalid'?:boolean}>;
};
export type InputProps=InputHTMLAttributes<HTMLInputElement> & {ref?:Ref<HTMLInputElement>};
export type TextareaProps=TextareaHTMLAttributes<HTMLTextAreaElement> & {ref?:Ref<HTMLTextAreaElement>};
/** Controlled single selection. Supply option elements as children. */
export type SelectProps={
  id?:string;
  'aria-label':string;
  'aria-describedby'?:string;
  'aria-invalid'?:boolean;
  disabled?:boolean;
  searchable?:boolean;
  value:string;
  onValueChange:(value:string)=>void;
  children:ReactNode;
};
export type SwitchProps={
  id?:string;label:string;checked:boolean;onChange:(value:boolean)=>void;disabled?:boolean;describedBy?:string;
};
export type CheckboxProps=SwitchProps;
export type RangeProps=Omit<InputHTMLAttributes<HTMLInputElement>,'type'|'className'>;
export type PanelProps=HTMLAttributes<HTMLElement>;
export type BadgeProps=HTMLAttributes<HTMLSpanElement> & {
  intent?:'neutral'|'success'|'danger'|'warning';overflow?:'wrap'|'truncate';
};
export type LoadingProps={text?:string;fill?:boolean};
export type InfoHelpProps={id?:string;label:string;text:string};
export type TabsProps={
  label:string;
  variant?:'underline'|'segmented';
  items:readonly {value:string;label:string;panelId:string;disabled?:boolean}[];
  value:string;
  onValueChange:(value:string)=>void;
};
export type AlertProps={intent?:'info'|'success'|'warning'|'error';children:ReactNode};

export type ControlProps={
  Button:ButtonProps;IconButton:IconButtonProps;RowButton:RowButtonProps;
  Field:FieldProps;Input:InputProps;Textarea:TextareaProps;Select:SelectProps;
  Switch:SwitchProps;Checkbox:CheckboxProps;Range:RangeProps;
  Panel:PanelProps;Badge:BadgeProps;Loading:LoadingProps;InfoHelp:InfoHelpProps;
  Tabs:TabsProps;Alert:AlertProps;
};

// Resolve inside the current Frame. Events and refs stay in this React tree.
function control<K extends keyof ControlProps>(name:K){
  function Control(props:ControlProps[K]){
    return createElement<ControlProps[K]>(useRuntime().controls[name],props);
  }
  Control.displayName='SR.'+name;
  return Control;
}

export const Button=control('Button');
export const IconButton=control('IconButton');
export const RowButton=control('RowButton');
export const Field=control('Field');
export const Input=control('Input');
export const Textarea=control('Textarea');
export const Select=control('Select');
export const Switch=control('Switch');
export const Checkbox=control('Checkbox');
export const Range=control('Range');
export const Panel=control('Panel');
export const Badge=control('Badge');
export const Loading=control('Loading');
export const InfoHelp=control('InfoHelp');
export const Tabs=control('Tabs');
export const Alert=control('Alert');
