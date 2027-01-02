import {CircleAlert,CircleCheck,Info,TriangleAlert} from 'lucide-react';
import type {ReactNode} from 'react';

const icons={info:Info,success:CircleCheck,warning:TriangleAlert,error:CircleAlert};

export function Alert({intent='info',children}:{intent?:keyof typeof icons;children:ReactNode}){
  const Icon=icons[intent];
  return <div className="sr-alert" data-intent={intent} role={intent==='error'?'alert':'status'}>
    <Icon size={16} aria-hidden="true"/><div>{children}</div>
  </div>;
}
