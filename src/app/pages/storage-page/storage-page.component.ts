import { Component } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { StorageManagerComponent } from '../../components/storage-manager/storage-manager.component';
import { NavbarComponent } from '../../components/navbar/navbar.component';
import { RoutePath } from '../../components/models';

@Component({
  selector: 'app-storage-page',
  imports: [StorageManagerComponent, NavbarComponent, NgTemplateOutlet],
  templateUrl: './storage-page.component.html',
  styles: [':host { display: block; }'],
})
export class StoragePageComponent {
  protected readonly RoutePath = RoutePath;
}
