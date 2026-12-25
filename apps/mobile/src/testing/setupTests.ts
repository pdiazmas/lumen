import { configure } from '@testing-library/react-native';

// Un segundo, el margen por defecto, no basta en el CI para lo que espera a propósito (300 ms al
// teclear) con todas las pruebas a la vez. Si algo no llega, falla igual.
configure({ asyncUtilTimeout: 5_000 });
