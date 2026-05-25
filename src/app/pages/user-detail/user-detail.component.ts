import { AsyncPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';

@Component({
  selector: 'app-user-detail',
  imports: [AsyncPipe, RouterLink],
  templateUrl: './user-detail.component.html',
  styleUrl: './user-detail.component.css'
})
export class UserDetailComponent {
  private readonly route = inject(ActivatedRoute);

  readonly userId$ = this.route.paramMap.pipe(
    map((params) => params.get('id') ?? 'sin-id')
  );
}
