import type { ProgramatterService } from "./service";

let currentService: ProgramatterService | null = null;

export function setPmService(service: ProgramatterService | null): void {
  currentService = service;
}

export function getPmService(): ProgramatterService | null {
  return currentService;
}
