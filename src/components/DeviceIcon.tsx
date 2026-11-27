import { Laptop, Smartphone, Tablet } from 'lucide-react';
import type { DeviceType } from '../../shared/types.ts';

interface DeviceIconProps {
  type: DeviceType;
  className?: string;
}

export function DeviceIcon({ type, className = 'w-4 h-4' }: DeviceIconProps) {
  if (type === 'mobile') return <Smartphone className={className} />;
  if (type === 'tablet') return <Tablet className={className} />;
  return <Laptop className={className} />;
}
