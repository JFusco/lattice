import React from 'react';
import { PublishedPage } from '../../components/page/PublishedPage';
import { readRoute } from '../../components/page/readRoute';
export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ route: string[] }> };
export async function generateMetadata({ params }: Props) {
  const inventory = await readRoute('/' + (await params).route.join('/'));
  return { title: inventory.pageTitle };
}
export default async function Page({ params }: Props) {
  return <PublishedPage inventory={await readRoute('/' + (await params).route.join('/'))} />;
}
