import { Chip } from '@mui/material';
import { humanise, statusTone } from './statusTone';

export default function StatusChip({ status, label, size = 'small' }) {
  const tone = statusTone(status);
  return (
    <Chip
      size={size}
      label={label ?? humanise(status)}
      color={tone}
      variant={tone === 'default' ? 'outlined' : 'filled'}
      sx={tone === 'default' ? undefined : { opacity: 0.95 }}
    />
  );
}
