import { fireEvent, screen } from '@testing-library/react-native';

/** Un perfil profesional que ya vale para inscribirse. */
export const PROFILE = {
  name: 'Marta Soler',
  headline: 'Cinco años de sala',
  about: '',
  province: 'lleida' as const,
  experience: [],
  education: [],
  skills: [],
  languages: [],
  availability: 'inmediata' as const,
  openToWork: true,
};

/** Rellena el formulario de publicar con un turno suelto: el día, `AAAA-MM-DD`, y lo que se paga. */
export async function fillShift(day: string, pay: string) {
  await fireEvent.changeText(await screen.findByLabelText('Puesto'), 'Refuerzo de barra');
  await fireEvent.changeText(screen.getByLabelText('Descripción'), 'Barra y terraza.');
  await fireEvent.press(screen.getByRole('button', { name: 'Turno suelto' }));
  const typed = day.split('-').reverse().join('');
  await fireEvent.changeText(await screen.findByLabelText('Día del turno'), typed);
  await fireEvent.changeText(screen.getByLabelText('Hora de inicio'), '2000');
  await fireEvent.changeText(screen.getByLabelText('Horas'), '5');
  await fireEvent.press(screen.getByRole('button', { name: 'Lleida' }));
  await fireEvent.changeText(screen.getByLabelText('Bruto por hora (€)'), pay);
  await fireEvent.changeText(screen.getByLabelText('Convenio aplicable'), 'Hostelería');
}
