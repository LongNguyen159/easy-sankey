import { CompactDialogCloseDirective } from '../shared/compact-dialog-close.directive';
import {ChangeDetectionStrategy, Component} from '@angular/core';
import {MatButtonModule} from '@angular/material/button';
import { MatDialogModule} from '@angular/material/dialog';
import { CommonModule } from '@angular/common';

@Component({
    selector: 'app-input-dialog',
    imports: [CompactDialogCloseDirective, MatButtonModule, MatDialogModule,
        CommonModule
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './did-you-know-dialog.component.html',
    styleUrl: './did-you-know-dialog.component.scss'
})
export class DidYouKnowDialogComponent {}
