import React from 'react';
import { inventory } from '../components/page/inventory';
import { PublishedPage } from '../components/page/PublishedPage';
export default function Page() {
  return <PublishedPage inventory={inventory} />;
}
