import { MobileLayoutService } from '../../services/mobile-layout.service';
import { Component, inject } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { StorageManagerComponent } from '../../components/storage-manager/storage-manager.component';
import { NavbarComponent } from '../../components/navbar/navbar.component';
import { RoutePath } from '../../components/models';
import { DataService } from '../../services/data.service';

@Component({
  selector: 'app-storage-page',
  imports: [StorageManagerComponent, NavbarComponent, NgTemplateOutlet, MatButtonModule],
  templateUrl: './storage-page.component.html',
  styles: [':host { display: block; }'],
})
export class StoragePageComponent {
  protected readonly RoutePath = RoutePath;
  protected readonly compact = inject(MobileLayoutService).active;
  protected readonly data = inject(DataService);
}
