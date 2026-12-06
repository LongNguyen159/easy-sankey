import { Component } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { StorageManagerComponent } from '../../components/storage-manager/storage-manager.component';
import { NavbarComponent } from '../../components/navbar/navbar.component';
import { RoutePath } from '../../components/models';

@Component({
  selector: 'app-storage-page',
  imports: [StorageManagerComponent, NavbarComponent, NgTemplateOutlet, MatButtonModule, MatIconModule, MatTooltipModule],
  templateUrl: './storage-page.component.html',
  styles: [':host { display: block; }'],
})
export class StoragePageComponent {
  protected readonly RoutePath = RoutePath;
}
