import { Component, CUSTOM_ELEMENTS_SCHEMA, input, output } from '@angular/core';
import '../ionic-config';
import { defineCustomElement } from '@ionic/core/components/ion-toggle.js';

defineCustomElement();

@Component({
  selector: 'app-ionic-toggle',
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <ion-toggle label-placement="end" [checked]="checked()" (ionChange)="onToggle($event)">
      <ng-content />
    </ion-toggle>
  `,
  styles: `
    ion-toggle {
      --track-background: color-mix(in srgb, currentColor 20%, transparent);
      --track-background-checked: var(--mat-sys-primary);
      vertical-align: middle;
    }
  `,
})
export class IonicToggleComponent {
  readonly checked = input.required<boolean>();
  readonly checkedChange = output<boolean>();

  protected onToggle(event: Event): void {
    this.checkedChange.emit((event as CustomEvent<{ checked: boolean }>).detail.checked);
  }
}
