import { Component } from '@angular/core';
import { FixCostInputComponent } from '../../components/fix-cost-input/fix-cost-input.component';
import { RoutePath } from '../../components/models';
import { NavbarComponent } from '../../components/navbar/navbar.component';

@Component({
  selector: 'app-fix-costs-page',
  host: { class: 'block' },
  imports: [NavbarComponent, FixCostInputComponent],
  template: `
    <app-navbar #navbar [backLink]="mainPage" backLabel="Main" [showLogo]="false"></app-navbar>
    <div class="mx-auto max-w-5xl p-4 app-compact-page-padding" [style.--recurring-toolbar-top]="navbar.visibleHeight() + 'px'">
      <app-fix-cost-input></app-fix-cost-input>
    </div>
  `,
})
export class FixCostsPageComponent {
  protected readonly mainPage = RoutePath.MainPage;
}
