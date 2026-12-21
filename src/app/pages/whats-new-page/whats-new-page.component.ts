import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { NavbarComponent } from '../../components/navbar/navbar.component';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { RouterLink } from '@angular/router';
import { version } from '../../../../package.json';
import { UiService } from '../../services/ui.service';
import { RoutePath } from '../../components/models';

import { releaseNoteIntro, releaseNoteSections } from './release-notes';

@Component({
    selector: 'app-whats-new-page',
    imports: [NavbarComponent, MatButtonModule, MatCardModule, RouterLink],
    templateUrl: './whats-new-page.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WhatsNewPageComponent {
  protected readonly uiService = inject(UiService);
  protected readonly RoutePath = RoutePath;
  protected readonly appVersion = version;
  protected readonly intro = releaseNoteIntro;
  protected readonly sections = releaseNoteSections;
}
