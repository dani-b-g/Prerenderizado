import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-home',
  imports: [RouterLink],
  templateUrl: './home.component.html',
  styleUrl: './home.component.css'
})
export class HomeComponent {
  readonly examples = [
    { id: '42', name: 'Laura Martin', area: 'Ventas' },
    { id: '128', name: 'Daniel Ruiz', area: 'Operaciones' },
    { id: '204', name: 'Marta Gomez', area: 'Soporte' }
  ];
}
