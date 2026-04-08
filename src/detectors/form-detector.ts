import { Page } from 'playwright';
import { DetectedElement, FormInfo, InputInfo } from '../types/index.js';
import { generateElementId } from './utils.js';

export async function detectForms(page: Page, pageUrl: string): Promise<FormInfo[]> {
  const forms: FormInfo[] = [];

  const formElements = await page.$$('form');

  for (const form of formElements) {
    try {
      const formInfo = await extractFormInfo(form, page, pageUrl);
      if (formInfo) forms.push(formInfo);
    } catch {
      // Skip forms that can't be processed
    }
  }

  // Also detect standalone inputs not in forms (common in SPAs)
  const standaloneInputs = await page.$$('input:not(form input), textarea:not(form textarea), select:not(form select)');
  if (standaloneInputs.length > 0) {
    const virtualForm = await createVirtualForm(standaloneInputs, page, pageUrl);
    if (virtualForm && virtualForm.inputs.length > 0) {
      forms.push(virtualForm);
    }
  }

  return forms;
}

export async function detectInputs(page: Page, pageUrl: string): Promise<DetectedElement[]> {
  const inputs: DetectedElement[] = [];

  const selectors = [
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"])',
    'textarea',
    'select'
  ];

  for (const selector of selectors) {
    const elements = await page.$$(selector);
    for (const element of elements) {
      try {
        const input = await extractInputElement(element, page, pageUrl);
        if (input) inputs.push(input);
      } catch {
        // Skip elements that can't be processed
      }
    }
  }

  return inputs;
}

async function extractFormInfo(form: any, page: Page, pageUrl: string): Promise<FormInfo | null> {
  const attributes = await form.evaluate((el: HTMLFormElement) => {
    // Helper to check if ID is safe for CSS selector
    const isSafeId = (id: string): boolean => {
      return /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(id);
    };

    return {
      id: el.id && isSafeId(el.id) ? el.id : undefined,
      action: el.action || undefined,
      method: el.method || undefined,
      className: el.className || ''
    };
  });

  // Generate selector - prefer action-based or method-based selectors
  let selector = 'form';
  if (attributes.id) {
    selector = `#${attributes.id}`;
  } else if (attributes.action) {
    selector = `form[action="${attributes.action}"]`;
  } else if (attributes.className) {
    const safeClass = attributes.className.split(' ').filter((c: string) => c && !c.includes(':') && !c.match(/^css-/))[0];
    if (safeClass) {
      selector = `form.${safeClass}`;
    }
  }

  const inputs = await extractFormInputs(form, page);

  return {
    id: generateElementId('form', pageUrl, selector),
    selector,
    action: attributes.action,
    method: attributes.method,
    inputs
  };
}

async function extractFormInputs(form: any, page: Page): Promise<InputInfo[]> {
  const inputs: InputInfo[] = [];

  const inputElements = await form.$$('input:not([type="hidden"]):not([type="submit"]):not([type="button"]), textarea, select');

  for (const input of inputElements) {
    try {
      const info = await extractInputInfo(input);
      if (info) inputs.push(info);
    } catch {
      // Skip inputs that can't be processed
    }
  }

  return inputs;
}

async function extractInputInfo(input: any): Promise<InputInfo | null> {
  return await input.evaluate((el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) => {
    const tagName = el.tagName.toLowerCase();
    const type = el instanceof HTMLInputElement ? el.type : tagName;

    // Helper to check if ID is safe for CSS selector
    const isSafeId = (id: string): boolean => {
      return /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(id);
    };

    // Find associated label
    let label: string | undefined;
    if (el.id) {
      const labelEl = document.querySelector(`label[for="${el.id}"]`);
      if (labelEl) {
        label = labelEl.textContent?.trim();
      }
    }
    if (!label) {
      const parentLabel = el.closest('label');
      if (parentLabel) {
        label = parentLabel.textContent?.trim();
      }
    }
    if (!label) {
      // Try placeholder as fallback label
      const placeholder = (el as HTMLInputElement).placeholder;
      if (placeholder) {
        label = placeholder;
      }
    }

    // Generate selector - prioritize reliable selectors
    let selector = tagName;
    if (el.name && isSafeId(el.name)) {
      selector = `${tagName}[name="${el.name}"]`;
    } else if (el.id && isSafeId(el.id)) {
      selector = `#${el.id}`;
    } else if (type && type !== 'text') {
      // Use type-based selector for specific input types
      selector = `${tagName}[type="${type}"]`;
    } else if ((el as HTMLInputElement).placeholder) {
      selector = `${tagName}[placeholder="${(el as HTMLInputElement).placeholder}"]`;
    }

    return {
      id: el.id || el.name || `input_${Math.random().toString(36).substr(2, 9)}`,
      name: el.name || '',
      type,
      selector,
      required: el.required || el.hasAttribute('required'),
      placeholder: el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
        ? el.placeholder
        : undefined,
      pattern: el instanceof HTMLInputElement ? el.pattern || undefined : undefined,
      label
    };
  });
}

async function extractInputElement(element: any, page: Page, pageUrl: string): Promise<DetectedElement | null> {
  const isVisible = await element.isVisible();
  const isEnabled = await element.isEnabled();

  const info = await element.evaluate((el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) => {
    const tagName = el.tagName.toLowerCase();
    const type = el instanceof HTMLInputElement ? el.type : tagName;

    // Helper to check if ID is safe for CSS selector
    const isSafeId = (id: string): boolean => {
      return /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(id);
    };

    // Generate selector - prioritize reliable selectors
    let selector = tagName;
    if (el.name && isSafeId(el.name)) {
      selector = `${tagName}[name="${el.name}"]`;
    } else if (el.id && isSafeId(el.id)) {
      selector = `#${el.id}`;
    } else if ((el as HTMLInputElement).placeholder) {
      const placeholder = (el as HTMLInputElement).placeholder.replace(/"/g, '\\"');
      selector = `${tagName}[placeholder="${placeholder}"]`;
    } else if (type && type !== 'text') {
      selector = `${tagName}[type="${type}"]`;
    }

    // Find label
    let label = '';
    if (el.id) {
      const labelEl = document.querySelector(`label[for="${el.id}"]`);
      if (labelEl) {
        label = labelEl.textContent?.trim() || '';
      }
    }
    if (!label) {
      const parentLabel = el.closest('label');
      if (parentLabel) {
        label = parentLabel.textContent?.trim() || '';
      }
    }
    if (!label && (el as HTMLInputElement).placeholder) {
      label = (el as HTMLInputElement).placeholder;
    }

    const attrs: Record<string, string> = {};
    for (const attr of el.attributes) {
      attrs[attr.name] = attr.value;
    }

    return {
      selector,
      type,
      label,
      placeholder: (el as HTMLInputElement).placeholder || '',
      attrs
    };
  });

  const box = await element.boundingBox();

  return {
    id: generateElementId('input', pageUrl, info.selector),
    type: 'input',
    selector: info.selector,
    text: info.label || info.placeholder,
    tagName: await element.evaluate((el: Element) => el.tagName.toLowerCase()),
    attributes: info.attrs,
    pageUrl,
    isVisible,
    isEnabled,
    boundingBox: box ? { x: box.x, y: box.y, width: box.width, height: box.height } : undefined
  };
}

async function createVirtualForm(inputs: any[], page: Page, pageUrl: string): Promise<FormInfo | null> {
  const formInputs: InputInfo[] = [];

  for (const input of inputs) {
    try {
      const info = await extractInputInfo(input);
      if (info) formInputs.push(info);
    } catch {
      // Skip
    }
  }

  return {
    id: generateElementId('virtual-form', pageUrl, 'standalone'),
    selector: 'body',
    inputs: formInputs
  };
}
