import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { discoveryApi } from './api';
import { PostGridScreen } from './PostGridScreen';

/** Publicaciones de un lugar, de la más reciente a la más antigua (SOC-12). */
export default function Place() {
  const { nombre = '' } = useLocalSearchParams<{ nombre: string }>();
  const load = useCallback((cursor: string | null) => discoveryApi.place(nombre, cursor), [nombre]);
  return <PostGridScreen title={nombre} load={nombre ? load : null} />;
}
