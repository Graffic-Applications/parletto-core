import React from 'react';
import { Dialog, DialogProps } from './Dialog';

interface ModalProps extends Omit<DialogProps, 'position'> {
  // Modal is just an alias for Dialog with center position
}

export const Modal: React.FC<ModalProps> = (props) => {
  return <Dialog {...props} position="center" />;
};

