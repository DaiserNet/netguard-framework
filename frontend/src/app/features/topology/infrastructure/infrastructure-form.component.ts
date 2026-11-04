import { Component, ElementRef, ViewChild, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { InfrastructureDraft, InfrastructureStore, infrastructurePayload, validateInfrastructure } from './infrastructure.store';
@Component({selector:'app-infrastructure-form',standalone:true,imports:[FormsModule],templateUrl:'./infrastructure-form.component.html',styleUrl:'./infrastructure-form.component.scss'})
export class InfrastructureFormComponent {
  readonly store=inject(InfrastructureStore);
  @ViewChild('modal') modal!:ElementRef<HTMLDialogElement>;
  name=''; alias=''; type='Servidor'; action='REGISTER_INFRA';
  config=JSON.stringify({host:'srv-01',dirIp:'192.168.10.20',mask:'255.255.255.0',gateway:'192.168.10.1'},null,2);
  readonly error=signal(''); readonly notice=signal(''); readonly payload=signal('');
  open():void { this.error.set('');this.notice.set('');this.modal.nativeElement.showModal(); }
  close():void { this.modal.nativeElement.close(); }
  private value() { return validateInfrastructure(this.name,this.alias,this.type,this.action,this.config); }
  preview(): void { try {this.error.set('');this.payload.set(JSON.stringify(infrastructurePayload(this.value()),null,2));} catch(e){this.error.set((e as Error).message);} }
  async copy():Promise<void> {
    this.preview(); if(this.error()) return;
    try {await navigator.clipboard.writeText(this.payload());this.notice.set('Payload JSON copiado.');} catch {this.error.set('Selecciona el payload de abajo y cópialo con Ctrl+C.');}
  }
  save():void {
    try {this.error.set('');this.store.save(this.value());this.close();this.notice.set('Borrador guardado en este navegador. Pendiente de integración con el servidor.');this.name='';this.alias='';this.payload.set('');}
    catch(e){this.error.set((e as Error).message);}
  }
  inspect(d:InfrastructureDraft):void { this.payload.set(JSON.stringify(infrastructurePayload(d),null,2)); }
  remove(d:InfrastructureDraft):void { if(confirm(`¿Eliminar el borrador ${d.alias} de ${d.name}?`)) {try {this.store.remove(d.localId);this.payload.set('');}catch(e){this.notice.set((e as Error).message);}} }
}
