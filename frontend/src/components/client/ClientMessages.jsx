import React from 'react';
import { DirectMessages } from '../common/DirectMessages';

export const ClientMessages = ({ selfRole = 'CLIENT' } = {}) => (
  <DirectMessages accent={selfRole === 'DEVELOPER' ? 'teal' : 'indigo'} selfRole={selfRole} />
);
