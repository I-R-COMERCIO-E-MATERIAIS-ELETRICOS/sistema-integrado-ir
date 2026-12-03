// ============================================
// FATURAMENTO - script.js
// ============================================
const PORTAL_URL = window.location.origin;
const API_URL = `${window.location.origin}/api`;

let pedidos = [];
let isOnline = false;
let itemCounter = 0;
let clientesCache = {};
let estoqueCache = {};
let editingId = null;
let sessionToken = null;
let currentTabIndex = 0;
let currentMonth = new Date();
let lastDataHash = '';
let currentUser = null;
let currentFetchController = null;
let transportadorasCache = [];
const tabs = ['tab-geral', 'tab-faturamento', 'tab-itens', 'tab-entrega', 'tab-transporte'];

const ROLES_CHECKBOX = ['administrador', 'financeiro'];
const NAMES_CHECKBOX = [];

function detectResponsavelFromUser() {
    if (!currentUser) return '';
    const fullName = (currentUser.name || currentUser.nome || currentUser.username || '').trim();
    if (!fullName) return '';
    const firstName = fullName.split(' ')[0];
    const map = {
        'roberto': 'Roberto',
        'rosemeire': 'Rosemeire',
        'pollyanna': 'Pollyanna',
        'isaque': 'Isaque',
        'gustavo': 'Gustavo',
        'Victor': 'Victor',
        'luiz': 'Luiz'
    };
    return map[firstName.toLowerCase()] || firstName;
}

function userCanToggleEmissao() {
    if (!currentUser) return false;
    if (currentUser.is_admin === true) return true;
    const sector = (currentUser.sector || '').toLowerCase();
    if (ROLES_CHECKBOX.some(r => sector.includes(r))) return true;
    const name = (currentUser.name || currentUser.nome || currentUser.username || '').toLowerCase();
    if (NAMES_CHECKBOX.some(n => name.includes(n))) return true;
    return false;
}

function toUpperCase(value) { return value ? String(value).toUpperCase() : ''; }

function formatarCNPJ(cnpj) {
    if (!cnpj) return '';
    cnpj = String(cnpj).replace(/\D/g, '');
    if (cnpj.length <= 14) {
        return cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2}).*/, '$1.$2.$3/$4-$5');
    }
    return cnpj;
}

function formatarMoeda(valor) {
    if (typeof valor === 'string' && valor.startsWith('R$')) return valor;
    const num = parseFloat(valor) || 0;
    return 'R$ ' + num.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function parseMoeda(valor) {
    if (!valor) return 0;
    const cleaned = String(valor)
        .replace(/[^\d.,]/g, '')
        .replace(/\.(?=\d{3}[,.])/g, '')
        .replace(',', '.');
    return parseFloat(cleaned) || 0;
}

function showMessage(message, type = 'success') {
    if (window.IR && IR.toast) return IR.toast(message, type);
    const div = document.createElement('div');
    div.className = `floating-message ${type}`;
    div.textContent = message;
    document.body.appendChild(div);
    setTimeout(() => {
        div.style.animation = 'slideOut 0.3s ease forwards';
        setTimeout(() => div.remove(), 300);
    }, 2000);
}

function getDataLocalISO() {
    const hoje = new Date();
    const ano = hoje.getFullYear();
    const mes = String(hoje.getMonth() + 1).padStart(2, '0');
    const dia = String(hoje.getDate()).padStart(2, '0');
    return `${ano}-${mes}-${dia}`;
}

function formatarData(data) {
    if (!data) return '';
    if (typeof data === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data)) {
        const [ano, mes, dia] = data.split('-');
        return `${dia}/${mes}/${ano}`;
    }
    const d = new Date(data);
    if (isNaN(d.getTime())) return '';
    const dia = String(d.getDate()).padStart(2, '0');
    const mes = String(d.getMonth() + 1).padStart(2, '0');
    const ano = d.getFullYear();
    return `${dia}/${mes}/${ano}`;
}

function getDataAtual() {
    const hoje = new Date();
    const dia = String(hoje.getDate()).padStart(2, '0');
    const mes = String(hoje.getMonth() + 1).padStart(2, '0');
    const ano = hoje.getFullYear();
    return `${dia}/${mes}/${ano}`;
}

document.addEventListener('DOMContentLoaded', () => { verificarAutenticacao(); });

async function verificarAutenticacao() {
    const urlParams = new URLSearchParams(window.location.search);
    const tokenFromUrl = urlParams.get('sessionToken');

    if (tokenFromUrl) {
        sessionToken = tokenFromUrl;
        sessionStorage.setItem('pedidosSession', tokenFromUrl);
        window.history.replaceState({}, document.title, window.location.pathname);
    } else {
        sessionToken = sessionStorage.getItem('pedidosSession');
    }

    if (!sessionToken) {
        if (window.IR) IR.denied('Sessão expirada'); else mostrarTelaAcessoNegado();
        return;
    }

    if (window.IR) IR.setToken(sessionToken);

    try {
        const meRes = await fetch(`${API_URL}/pedidos/me`, {
            headers: { 'X-Session-Token': sessionToken }
        });
        if (meRes.ok) {
            currentUser = await meRes.json();
            sessionStorage.setItem('pedidosUserData', JSON.stringify(currentUser));
        } else if (meRes.status === 401) {
            if (window.IR) IR.denied('Sua sessão expirou'); else mostrarTelaAcessoNegado('Sua sessão expirou');
            return;
        }
    } catch (e) {
        try {
            const userData = sessionStorage.getItem('pedidosUserData');
            if (userData) currentUser = JSON.parse(userData);
        } catch (e2) {}
    }
    if (window.IR) {
        await IR.preencherVendedores(document.getElementById('vendedor'));
    }
    inicializarApp();
}

function mostrarTelaAcessoNegado(mensagem = 'NÃO AUTORIZADO') {
    document.body.innerHTML = `<div class="access-denied"><h1>${mensagem}</h1><p>Somente usuários autenticados podem acessar esta área.</p><a href="${PORTAL_URL}">IR PARA O PORTAL</a></div>`;
}

function inicializarApp() {
    updateMonthDisplay();
    loadPedidosDirectly();
    loadEstoque();
    loadTransportadorasCache();
    loadAllClientesCache();

    document.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
            const formModal = document.getElementById('formModal');
            if (formModal && formModal.classList.contains('show')) {
                const activeElement = document.activeElement;
                if (activeElement && activeElement.tagName !== 'TEXTAREA') {
                    e.preventDefault();
                    savePedido();
                }
            }
        }
    });

    document.addEventListener('input', (e) => {
        const upperIds = ['razaoSocial', 'inscricaoEstadual', 'endereco', 'telefone', 'contato', 'documento', 'localEntrega', 'setor', 'valorFrete'];
        if (upperIds.includes(e.target.id) ||
            (e.target.id && (e.target.id.startsWith('especificacao-') || e.target.id.startsWith('codigoEstoque-') || e.target.id.startsWith('ncm-')))) {
            const start = e.target.selectionStart;
            const end = e.target.selectionEnd;
            e.target.value = e.target.value.toUpperCase();
            try { e.target.setSelectionRange(start, end); } catch (e) {}
        }
        if (e.target.id === 'cnpj') {
            e.target.value = formatarCNPJ(e.target.value);
        }
    });
    setInterval(() => { if (isOnline) loadPedidosDirectly(); }, 30000);
}

async function syncData() {
    const btnSync = document.getElementById('btnSync');
    if (btnSync) { btnSync.classList.add('syncing'); btnSync.disabled = true; }
    try {
        await loadPedidosDirectly();
        await loadEstoque();
        await loadTransportadorasCache();
        showMessage('Dados sincronizados', 'success');
    } catch (error) {
        showMessage('Erro ao sincronizar', 'error');
    } finally {
        if (btnSync) { btnSync.classList.remove('syncing'); btnSync.disabled = false; }
    }
}

async function loadPedidosDirectly() {
    if (currentFetchController) currentFetchController.abort();
    currentFetchController = new AbortController();
    const signal = currentFetchController.signal;
    const mesFetch = currentMonth.getMonth();
    const anoFetch = currentMonth.getFullYear();
    try {
        const response = await fetch(`${API_URL}/pedidos?mes=${mesFetch}&ano=${anoFetch}`, {
            headers: { 'X-Session-Token': sessionToken },
            cache: 'no-cache',
            signal
        });
        if (response.status === 401) {
            sessionStorage.removeItem('pedidosSession');
            if (window.IR) IR.denied('Sua sessão expirou'); else mostrarTelaAcessoNegado('SUA SESSÃO EXPIROU');
            return;
        }
        if (!response.ok) {
            isOnline = false;
            setTimeout(() => loadPedidosDirectly(), 5000);
            return;
        }
        const data = await response.json();
        if (mesFetch !== currentMonth.getMonth() || anoFetch !== currentMonth.getFullYear()) return;
        pedidos = data;
        atualizarCacheClientes(pedidos);
        isOnline = true;
        lastDataHash = JSON.stringify(pedidos.map(p => p.id));
        currentFetchController = null;
        updateDisplay();
    } catch (error) {
        if (error.name === 'AbortError') return;
        isOnline = false;
        setTimeout(() => loadPedidosDirectly(), 5000);
    }
}

async function loadPedidos() { return loadPedidosDirectly(); }

async function loadTransportadorasCache() {
    try {
        const response = await fetch(`${API_URL}/transportadoras?page=1&limit=200`, {
            headers: { 'Accept': 'application/json', 'X-Session-Token': sessionToken }
        });
        if (!response.ok) return;
        const result = await response.json();
        const lista = Array.isArray(result) ? result : (result.data || []);
        transportadorasCache = lista.map(t => t.nome.trim().toUpperCase()).filter(Boolean).sort();
        updateTransportadoraSelects();
    } catch (e) { console.error('Erro ao carregar transportadoras:', e); }
}

function updateTransportadoraSelects() {
    const sel = document.getElementById('transportadora');
    if (sel) {
        const current = sel.value;
        sel.innerHTML = '<option value="">Selecione...</option>' +
            transportadorasCache.map(n => `<option value="${n}">${n}</option>`).join('');
        if (current) sel.value = current;
    }
}

async function loadEstoque() {
    try {
        const response = await fetch(`${API_URL}/estoque`, {
            headers: { 'X-Session-Token': sessionToken }
        });
        if (response.status === 401) {
            sessionStorage.removeItem('pedidosSession');
            if (window.IR) IR.denied('Sua sessão expirou'); else mostrarTelaAcessoNegado('SUA SESSÃO EXPIROU');
            return;
        }
        if (response.ok) {
            const items = await response.json();
            estoqueCache = {};
            items.forEach(item => { estoqueCache[item.codigo.toString()] = item; });
        }
    } catch (error) { console.error('Erro ao carregar estoque:', error); }
}

function atualizarCacheClientes(lista) {
    lista.forEach(pedido => {
        const cnpj = pedido.cnpj?.trim();
        if (!cnpj) return;
        const existing = clientesCache[cnpj];
        const existingDate = existing ? new Date(existing._created_at || 0) : new Date(0);
        const newDate = new Date(pedido.created_at || 0);
        if (!existing || newDate >= existingDate) {
            clientesCache[cnpj] = {
                razaoSocial: pedido.razao_social,
                inscricaoEstadual: pedido.inscricao_estadual,
                endereco: pedido.endereco,
                telefone: pedido.telefone,
                contato: pedido.contato,
                email: pedido.email || '',
                documento: pedido.documento,
                localEntrega: pedido.local_entrega,
                setor: pedido.setor,
                transportadora: pedido.transportadora,
                valorFrete: pedido.valor_frete,
                vendedor: pedido.vendedor,
                peso: pedido.peso,
                quantidade: pedido.quantidade,
                volumes: pedido.volumes,
                previsaoEntrega: pedido.previsao_entrega,
                items: Array.isArray(pedido.items) ? pedido.items : [],
                _created_at: pedido.created_at
            };
        }
    });
}

async function loadAllClientesCache() {
    try {
        const response = await fetch(`${API_URL}/pedidos`, {
            headers: { 'X-Session-Token': sessionToken },
            cache: 'no-cache'
        });
        if (!response.ok) return;
        const todos = await response.json();
        atualizarCacheClientes(todos);
    } catch (e) { console.error('Erro ao carregar cache global de clientes:', e); }
}

function buscarClientePorCNPJ(cnpj) {
    cnpj = cnpj.replace(/\D/g, '');
    const suggestionsDiv = document.getElementById('cnpjSuggestions');
    if (!suggestionsDiv) return;
    if (cnpj.length < 3) {
        suggestionsDiv.innerHTML = '';
        suggestionsDiv.style.display = 'none';
        return;
    }
    const matches = Object.keys(clientesCache).filter(key => key.replace(/\D/g, '').includes(cnpj));
    if (matches.length === 0) {
        suggestionsDiv.innerHTML = '';
        suggestionsDiv.style.display = 'none';
        return;
    }
    suggestionsDiv.innerHTML = '';
    matches.forEach(cnpjKey => {
        const cliente = clientesCache[cnpjKey];
        const div = document.createElement('div');
        div.className = 'autocomplete-item';
        div.innerHTML = `<strong>${formatarCNPJ(cnpjKey)}</strong><br>${cliente.razaoSocial}`;
        div.onclick = () => preencherDadosClienteCompleto(cnpjKey);
        suggestionsDiv.appendChild(div);
    });
    suggestionsDiv.style.display = 'block';
}

function preencherDadosClienteCompleto(cnpj) {
    const cliente = clientesCache[cnpj];
    if (!cliente) {
        document.getElementById('cnpjSuggestions').style.display = 'none';
        return;
    }
    document.getElementById('cnpj').value = formatarCNPJ(cnpj);
    document.getElementById('razaoSocial').value = cliente.razaoSocial || '';
    document.getElementById('inscricaoEstadual').value = cliente.inscricaoEstadual || '';
    document.getElementById('endereco').value = cliente.endereco || '';
    document.getElementById('telefone').value = cliente.telefone || '';
    document.getElementById('contato').value = cliente.contato || '';
    document.getElementById('email').value = cliente.email || '';
    document.getElementById('documento').value = cliente.documento || '';
    if (cliente.peso) document.getElementById('peso').value = cliente.peso;
    if (cliente.volumes) document.getElementById('volumes').value = cliente.volumes;
    document.getElementById('localEntrega').value = cliente.localEntrega || '';
    document.getElementById('setor').value = cliente.setor || '';
    if (cliente.previsaoEntrega) document.getElementById('previsaoEntrega').value = cliente.previsaoEntrega;
    const tSel = document.getElementById('transportadora');
    if (tSel && cliente.transportadora) {
        const opts = Array.from(tSel.options).map(o => o.value);
        if (opts.includes(cliente.transportadora)) tSel.value = cliente.transportadora;
    }
    document.getElementById('valorFrete').value = cliente.valorFrete || '';
    const vendedorSelect = document.getElementById('vendedor');
    if (vendedorSelect && cliente.vendedor) vendedorSelect.value = cliente.vendedor;
    if (cliente.items && Array.isArray(cliente.items) && cliente.items.length > 0) {
        document.getElementById('itemsContainer').innerHTML = '';
        itemCounter = 0;
        cliente.items.forEach((item, index) => {
            itemCounter++;
            const container = document.getElementById('itemsContainer');
            const tr = document.createElement('tr');
            tr.id = `item-${itemCounter}`;
            tr.innerHTML = buildItemRow(itemCounter, item, index);
            container.appendChild(tr);
            calcularValorItem(itemCounter);
        });
        atualizarQuantidadeTotalAutomatica();
        calcularTotais();
    }
    document.getElementById('cnpjSuggestions').style.display = 'none';
    showMessage('Dados do último pedido preenchidos automaticamente!', 'success');
}

function buildItemRow(counter, item, index) {
    const it = item || {};
    const idx = index != null ? index : counter - 1;
    return `
        <td><input type="text" value="${idx + 1}" readonly style="text-align: center; width: 50px;"></td>
        <td>
            <input type="text" id="codigoEstoque-${counter}" value="${it.codigoEstoque || ''}" class="codigo-estoque" onblur="verificarEstoque(${counter})" onchange="buscarDadosEstoque(${counter})">
        </td>
        <td><textarea id="especificacao-${counter}" rows="2">${it.especificacao || ''}</textarea></td>
        <td>
            <select id="unidade-${counter}">
                <option value="">-</option>
                <option value="UN" ${it.unidade === 'UN' ? 'selected' : ''}>UN</option>
                <option value="MT" ${it.unidade === 'MT' ? 'selected' : ''}>MT</option>
                <option value="KG" ${it.unidade === 'KG' ? 'selected' : ''}>KG</option>
                <option value="PC" ${it.unidade === 'PC' ? 'selected' : ''}>PC</option>
                <option value="CX" ${it.unidade === 'CX' ? 'selected' : ''}>CX</option>
                <option value="LT" ${it.unidade === 'LT' ? 'selected' : ''}>LT</option>
                <option value="BO" ${it.unidade === 'BO' ? 'selected' : ''}>BO</option>
                <option value="BA" ${it.unidade === 'BA' ? 'selected' : ''}>BA</option>
            </select>
        </td>
        <td>
            <input type="number" id="quantidade-${counter}" value="${it.quantidade || ''}" min="0" step="1" onchange="calcularValorItem(${counter}); verificarEstoque(${counter}); atualizarQuantidadeTotalAutomatica();" oninput="atualizarQuantidadeTotalAutomatica();">
        </td>
        <td>
            <input type="number" id="valorUnitario-${counter}" value="${it.valorUnitario || ''}" min="0" step="0.01" placeholder="0.00" onchange="calcularValorItem(${counter})">
        </td>
        <td><input type="text" id="valorTotal-${counter}" value="${it.valorTotal || ''}" readonly></td>
        <td><input type="text" id="ncm-${counter}" value="${it.ncm || ''}"></td>
        <td>
            <button type="button" onclick="removeItem(${counter})" class="danger small" style="padding: 6px 10px;">✕</button>
        </td>
    `;
}

function changeMonth(direction) {
    if (currentFetchController) currentFetchController.abort();
    currentMonth.setMonth(currentMonth.getMonth() + direction);
    pedidos = [];
    lastDataHash = '';
    updateMonthDisplay();
    updateTable();
    loadPedidosDirectly();
}

function updateMonthDisplay() {
    const months = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
                    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
    const monthName = months[currentMonth.getMonth()];
    const year = currentMonth.getFullYear();
    const element = document.getElementById('currentMonth');
    if (element) element.textContent = `${monthName} ${year}`;
}

function getPedidosForCurrentMonth() { return pedidos; }

function updateDisplay() {
    updateMonthDisplay();
    updateDashboard();
    updateTable();
    updateVendedoresFilter();
}

function updateDashboard() {
    const monthPedidos = getPedidosForCurrentMonth();
    const totalEmitidos = monthPedidos.filter(p => p.status === 'emitida').length;
    const totalPendentes = monthPedidos.filter(p => p.status === 'pendente').length;
    const ultimoCodigo = monthPedidos.length;
    const valorTotalMes = monthPedidos
        .filter(p => p.status === 'emitida')
        .reduce((acc, p) => acc + parseMoeda(p.valor_total), 0);

    document.getElementById('totalPedidos').textContent = ultimoCodigo;
    document.getElementById('totalEmitidos').textContent = totalEmitidos;
    document.getElementById('totalPendentes').textContent = totalPendentes;
    document.getElementById('valorTotal').textContent = formatarMoeda(valorTotalMes);
}

function updateVendedoresFilter() {
    const vendedores = new Set();
    pedidos.forEach(p => {
        if (p.responsavel?.trim()) vendedores.add(p.responsavel.trim());
        else if (p.vendedor?.trim()) vendedores.add(p.vendedor.trim());
    });
    const select = document.getElementById('filterVendedor');
    if (select) {
        const currentValue = select.value;
        select.innerHTML = '<option value="">Responsável</option>';
        Array.from(vendedores).sort().forEach(v => {
            const option = document.createElement('option');
            option.value = v; option.textContent = v;
            select.appendChild(option);
        });
        select.value = currentValue;
    }
}

function filterPedidos() { updateTable(); }

function updateTable() {
    const container = document.getElementById('pedidosContainer');
    const thead = document.querySelector('thead');
    let filtered = getPedidosForCurrentMonth();

    const search = document.getElementById('search').value.toLowerCase();
    const filterVendedor = document.getElementById('filterVendedor').value;
    const filterStatus = document.getElementById('filterStatus').value;

    if (search) {
        filtered = filtered.filter(p =>
            p.codigo?.toString().includes(search) ||
            (p.razao_social || '').toLowerCase().includes(search)
        );
    }
    if (filterVendedor) {
        filtered = filtered.filter(p =>
            (p.responsavel || '') === filterVendedor ||
            (p.vendedor || '') === filterVendedor
        );
    }
    if (filterStatus) filtered = filtered.filter(p => p.status === filterStatus);

    const canToggle = userCanToggleEmissao();
    let headerHtml;
    if (canToggle) {
        headerHtml = `<tr>
            <th style="width: 40px; text-align: center;"><span style="font-size: 1.1rem;">✓</span></th>
            <th>Nº Pedido</th><th>Razão Social</th><th>Nº NF</th><th>Data Emissão</th>
            <th>Valor Total</th><th>Status</th><th style="text-align: center;">Ações</th>
        </tr>`;
    } else {
        headerHtml = `<tr>
            <th>Nº Pedido</th><th>Razão Social</th><th>Nº NF</th><th>Data Emissão</th>
            <th>Valor Total</th><th>Status</th><th style="text-align: center;">Ações</th>
        </tr>`;
    }
    thead.innerHTML = headerHtml;

    if (filtered.length === 0) {
        if (currentFetchController) return;
        const colspan = canToggle ? 8 : 7;
        container.innerHTML = `<tr><td colspan="${colspan}" style="text-align:center;padding:2rem;">Nenhum registro encontrado</td></tr>`;
        return;
    }

    filtered.sort((a, b) => (parseInt(a.codigo) || 0) - (parseInt(b.codigo) || 0));

    container.innerHTML = filtered.map(pedido => {
        const emitida = pedido.status === 'emitida';
        const dataEmissao = pedido.data_emissao ? new Date(pedido.data_emissao).toLocaleDateString('pt-BR') : '-';
        let firstCell = '';
        if (canToggle) {
            firstCell = `<td style="text-align: center;"><div class="checkbox-wrapper">
                <input type="checkbox" class="styled-checkbox" id="check-${pedido.id}" ${emitida ? 'checked' : ''} onchange="toggleEmissao('${pedido.id}', this.checked)">
                <label for="check-${pedido.id}" class="checkbox-label-styled"></label>
            </div></td>`;
        }
        const actions = `<td><div class="actions">
            <button onclick="editPedido('${pedido.id}')" class="action-btn" style="background: #6B7280;">Editar</button>
            <button onclick="gerarEtiqueta('${pedido.id}')" class="action-btn" style="background: #1E3A8A;">Etiqueta</button>
            ${canToggle ? `<button onclick="confirmarExcluirPedido('${pedido.id}')" class="action-btn" style="background: #DC2626;">Excluir</button>` : ''}
        </div></td>`;
        const nfCell = canToggle
            ? `<td onclick="event.stopPropagation(); abrirModalDefinirNF('${pedido.id}')" style="cursor:pointer; text-decoration: underline dotted; text-underline-offset: 3px;" title="Clique para definir/editar o número da NF">${pedido.numero_nf || '-'}</td>`
            : `<td>${pedido.numero_nf || '-'}</td>`;
        if (canToggle) {
            return `<tr class="${emitida ? 'row-fechada' : ''}" data-id="${pedido.id}" style="cursor:pointer;">
                ${firstCell}
                <td><strong>${pedido.codigo}</strong></td>
                <td>${pedido.razao_social}</td>
                ${nfCell}
                <td>${dataEmissao}</td>
                <td><strong>${pedido.valor_total || 'R$ 0,00'}</strong></td>
                <td><span class="badge ${emitida ? 'fechada' : 'aberta'}">${emitida ? 'EMITIDO' : 'PENDENTE'}</span></td>
                ${actions}
            </tr>`;
        } else {
            return `<tr class="${emitida ? 'row-fechada' : ''}" data-id="${pedido.id}" style="cursor:pointer;">
                <td><strong>${pedido.codigo}</strong></td>
                <td>${pedido.razao_social}</td>
                ${nfCell}
                <td>${dataEmissao}</td>
                <td><strong>${pedido.valor_total || 'R$ 0,00'}</strong></td>
                <td><span class="badge ${emitida ? 'fechada' : 'aberta'}">${emitida ? 'EMITIDO' : 'PENDENTE'}</span></td>
                ${actions}
            </tr>`;
        }
    }).join('');

    document.querySelectorAll('#pedidosContainer tr').forEach(tr => {
        tr.addEventListener('click', function (e) {
            if (e.target.tagName === 'BUTTON' || e.target.tagName === 'INPUT' || e.target.closest('button') || e.target.closest('input')) return;
            const id = this.dataset.id;
            if (id) viewPedido(id);
        });
    });
}

async function openFormModal() {
    editingId = null;
    currentTabIndex = 0;
    document.getElementById('formTitle').textContent = 'Novo Pedido de Faturamento';
    const btnSaveEl = document.getElementById('btnSave');
    if (btnSaveEl) btnSaveEl.textContent = 'Salvar';
    resetForm();

    document.getElementById('codigo').value = '';
    document.getElementById('dataRegistro').value = getDataAtual();
    const responsavelAuto = detectResponsavelFromUser();
    const responsavelInput = document.getElementById('responsavel');
    if (responsavelInput && responsavelAuto) responsavelInput.value = responsavelAuto;

    updateNumeroNFVisibility();
    activateTab(0);
    document.getElementById('formModal').classList.add('show');
    updateTransportadoraSelects();
    if (window.IR) await IR.preencherVendedores(document.getElementById('vendedor'));
}

function updateNumeroNFVisibility() {
    const canToggle = userCanToggleEmissao();
    const group = document.getElementById('numeroNFGroup');
    if (group) group.style.display = canToggle ? '' : 'none';
}

function closeFormModal(silent = false) {
    const isEditing = editingId !== null;
    document.getElementById('formModal').classList.remove('show');
    resetForm();
    if (!silent) showMessage(isEditing ? 'Atualização cancelada' : 'Pedido cancelado', 'error');
}

function resetForm() {
    document.querySelectorAll('#formModal input:not([type="checkbox"]), #formModal textarea, #formModal select').forEach(input => {
        if (input.type === 'checkbox') input.checked = false;
        else if (input.id !== 'codigo' && input.id !== 'dataRegistro') input.value = '';
    });
    document.getElementById('itemsContainer').innerHTML = '';
    itemCounter = 0;
    addItem();
    atualizarQuantidadeTotalAutomatica();
}

function switchTab(tabId) {
    document.querySelectorAll('.tab-content').forEach(tab => tab.classList.remove('active'));
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    document.getElementById(tabId).classList.add('active');
    event.target.classList.add('active');
    currentTabIndex = tabs.indexOf(tabId);
    updateNavigationButtons();
}

function nextTab() {
    if (currentTabIndex < tabs.length - 1) { currentTabIndex++; activateTab(currentTabIndex); }
}
function previousTab() {
    if (currentTabIndex > 0) { currentTabIndex--; activateTab(currentTabIndex); }
}
function activateTab(index) {
    document.querySelectorAll('.tab-content').forEach(tab => tab.classList.remove('active'));
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    const tabId = tabs[index];
    document.getElementById(tabId).classList.add('active');
    document.querySelectorAll('.tab-btn')[index].classList.add('active');
    updateNavigationButtons();
}
function updateNavigationButtons() {
    const btnPrevious = document.getElementById('btnPrevious');
    const btnNext = document.getElementById('btnNext');
    if (!btnPrevious || !btnNext) return;
    btnPrevious.style.display = currentTabIndex === 0 ? 'none' : 'inline-block';
    btnNext.style.display = currentTabIndex === tabs.length - 1 ? 'none' : 'inline-block';
}

// ─── ITENS ───────────────────────────────────────────────────────────────────
function addItem() {
    itemCounter++;
    const container = document.getElementById('itemsContainer');
    const tr = document.createElement('tr');
    tr.id = `item-${itemCounter}`;
    tr.innerHTML = buildItemRow(itemCounter, {}, itemCounter - 1);
    container.appendChild(tr);
    atualizarQuantidadeTotalAutomatica();
}

function removeItem(id) {
    const item = document.getElementById(`item-${id}`);
    if (item) {
        item.remove();
        calcularTotais();
        atualizarQuantidadeTotalAutomatica();
    }
}

function calcularValorItem(id) {
    const quantidade = parseFloat(document.getElementById(`quantidade-${id}`).value) || 0;
    const valorUnitario = parseFloat(document.getElementById(`valorUnitario-${id}`).value) || 0;
    const valorTotal = quantidade * valorUnitario;
    document.getElementById(`valorTotal-${id}`).value = formatarMoeda(valorTotal);
    calcularTotais();
}

function calcularTotais() {
    let valorTotal = 0;
    document.querySelectorAll('[id^="item-"]').forEach(item => {
        const id = item.id.replace('item-', '');
        const valor = parseMoeda(document.getElementById(`valorTotal-${id}`).value);
        valorTotal += valor;
    });
    document.getElementById('valorTotalPedido').value = formatarMoeda(valorTotal);
}

function buscarDadosEstoque(itemId) {
    const codigoInput = document.getElementById(`codigoEstoque-${itemId}`);
    const especificacaoInput = document.getElementById(`especificacao-${itemId}`);
    const ncmInput = document.getElementById(`ncm-${itemId}`);
    if (!codigoInput || !especificacaoInput || !ncmInput) return;
    const codigo = codigoInput.value.trim();
    if (!codigo) return;
    const itemEstoque = estoqueCache[codigo];
    if (itemEstoque) {
        especificacaoInput.value = itemEstoque.descricao;
        ncmInput.value = itemEstoque.ncm;
    } else {
        showMessage('O item não foi encontrado', 'error');
    }
}

function verificarEstoque(itemId) {
    const codigoInput = document.getElementById(`codigoEstoque-${itemId}`);
    const quantidadeInput = document.getElementById(`quantidade-${itemId}`);
    if (!codigoInput || !quantidadeInput) return;
    const codigo = codigoInput.value.trim();
    const quantidadeSolicitada = parseFloat(quantidadeInput.value) || 0;
    if (!codigo || quantidadeSolicitada === 0) return;
    const itemEstoque = estoqueCache[codigo];
    if (!itemEstoque) return;
    const quantidadeDisponivel = parseFloat(itemEstoque.quantidade) || 0;
    if (quantidadeSolicitada > quantidadeDisponivel) {
        showMessage(`Esta quantidade não corresponde ao estoque do item ${codigo}`, 'error');
    }
}

function getItems() {
    const items = [];
    document.querySelectorAll('[id^="item-"]').forEach(item => {
        const id = item.id.replace('item-', '');
        const codigoEstoque = document.getElementById(`codigoEstoque-${id}`).value.trim();
        const especificacao = document.getElementById(`especificacao-${id}`).value.trim();
        const unidade = document.getElementById(`unidade-${id}`).value;
        const quantidade = parseFloat(document.getElementById(`quantidade-${id}`).value) || 0;
        const valorUnitario = parseFloat(document.getElementById(`valorUnitario-${id}`).value) || 0;
        const valorTotal = document.getElementById(`valorTotal-${id}`).value;
        const ncm = document.getElementById(`ncm-${id}`).value.trim();
        const temDados = codigoEstoque || especificacao || (unidade && unidade !== '') || quantidade > 0 || valorUnitario > 0 || ncm;
        if (temDados) {
            items.push({ item: items.length + 1, codigoEstoque, especificacao, unidade, quantidade, valorUnitario, valorTotal, ncm });
        }
    });
    return items;
}

// ─── QUANTIDADE TOTAL AUTOMÁTICA ─────────────────────────────────────────────
function atualizarQuantidadeTotalAutomatica() {
    const totalInput = document.getElementById('quantidade');
    if (!totalInput) return;
    const modal = document.getElementById('formModal') || document;
    const fields = Array.from(modal.querySelectorAll('input[id^="quantidade-"]'));
    const sum = fields.reduce((n, el) => {
        const v = Number(String(el.value || '').replace(',', '.'));
        return n + (Number.isFinite(v) ? v : 0);
    }, 0);
    totalInput.value = String(sum);
}
document.addEventListener('input', e => {
    if (e.target && (/^quantidade-/.test(e.target.id || ''))) atualizarQuantidadeTotalAutomatica();
});
document.addEventListener('change', e => {
    if (e.target && (/^quantidade-/.test(e.target.id || ''))) atualizarQuantidadeTotalAutomatica();
});

// ─── SALVAR ──────────────────────────────────────────────────────────────────
async function savePedido() {
    const responsavel = document.getElementById('responsavel').value.trim();
    if (!responsavel && !editingId) {
        showMessage('Por favor, selecione um responsável!', 'error');
        activateTab(0);
        return;
    }
    const cnpj = document.getElementById('cnpj').value.replace(/\D/g, '');
    const razaoSocial = document.getElementById('razaoSocial').value.trim();
    const endereco = document.getElementById('endereco').value.trim();
    const vendedor = document.getElementById('vendedor').value.trim();
    const items = getItems();
    if (!cnpj || !razaoSocial || !endereco) {
        showMessage(window.IR ? IR.ERRO_CAMPOS_OBRIGATORIOS : 'Verifique se todas as informações obrigatórias estão preenchidas', 'error');
        return;
    }
    const pedido = {
        cnpj,
        razao_social: razaoSocial,
        inscricao_estadual: document.getElementById('inscricaoEstadual').value.trim(),
        endereco,
        telefone: document.getElementById('telefone').value.trim(),
        contato: document.getElementById('contato').value.trim(),
        email: document.getElementById('email').value.trim().toLowerCase(),
        documento: document.getElementById('documento').value.trim(),
        valor_total: document.getElementById('valorTotalPedido').value,
        peso: document.getElementById('peso').value,
        quantidade: document.getElementById('quantidade').value,
        volumes: document.getElementById('volumes').value,
        local_entrega: document.getElementById('localEntrega').value.trim(),
        setor: document.getElementById('setor').value.trim(),
        previsao_entrega: document.getElementById('previsaoEntrega').value || null,
        transportadora: document.getElementById('transportadora').value.trim(),
        valor_frete: document.getElementById('valorFrete').value,
        vendedor,
        atualizado_por: (currentUser && (currentUser.name || currentUser.username) ? String(currentUser.name || currentUser.username).trim().split(/\s+/)[0].toUpperCase() : ''),
        ultima_atualizacao: new Date().toISOString()
    };
    if (items.length > 0) pedido.items = items;
    if (userCanToggleEmissao()) {
        const numeroNFInput = document.getElementById('numeroNF');
        pedido.numero_nf = numeroNFInput ? (numeroNFInput.value.trim() || null) : null;
    }
    if (!editingId) {
        pedido.responsavel = responsavel;
        pedido.status = 'pendente';
        pedido.data_registro = getDataLocalISO();
    } else {
        pedido.codigo = document.getElementById('codigo').value.trim();
    }
    try {
        const url = editingId ? `${API_URL}/pedidos/${editingId}` : `${API_URL}/pedidos`;
        const method = editingId ? 'PATCH' : 'POST';
        const response = await fetch(url, {
            method,
            headers: { 'Content-Type': 'application/json', 'X-Session-Token': sessionToken },
            body: JSON.stringify(pedido)
        });
        if (!response.ok) {
            const errorText = await response.text();
            console.error('❌ Erro do servidor:', errorText);
            throw new Error('Erro ao salvar pedido');
        }
        const wasEditing = !!editingId;
        const savedData = await response.json().catch(() => null);
        const savedCodigo = savedData?.codigo || pedido.codigo || '';
        await loadPedidos();
        closeFormModal(true);
        showMessage(wasEditing ? `Pedido ${pedido.codigo} atualizado` : `Pedido ${savedCodigo} registrado`, 'success');
    } catch (error) {
        console.error('Erro ao salvar:', error);
        showMessage('Erro ao salvar pedido!', 'error');
    }
}

// ─── EDITAR ──────────────────────────────────────────────────────────────────
async function editPedido(id) {
    const pedido = pedidos.find(p => p.id === id);
    if (!pedido) return;
    editingId = id;
    currentTabIndex = 0;
    document.getElementById('formTitle').textContent = `Editar Pedido Nº ${pedido.codigo}`;
    const btnSaveEl = document.getElementById('btnSave');
    if (btnSaveEl) btnSaveEl.textContent = 'Atualizar';
    updateTransportadoraSelects();

    document.getElementById('codigo').value = pedido.codigo;
    document.getElementById('documento').value = pedido.documento || '';
    updateNumeroNFVisibility();
    const numeroNFInput = document.getElementById('numeroNF');
    if (numeroNFInput) numeroNFInput.value = pedido.numero_nf || '';
    if (pedido.responsavel) document.getElementById('responsavel').value = pedido.responsavel;
    if (pedido.data_registro) document.getElementById('dataRegistro').value = formatarData(pedido.data_registro);

    document.getElementById('cnpj').value = formatarCNPJ(pedido.cnpj);
    document.getElementById('razaoSocial').value = pedido.razao_social;
    document.getElementById('inscricaoEstadual').value = pedido.inscricao_estadual || '';
    document.getElementById('endereco').value = pedido.endereco;
    document.getElementById('telefone').value = pedido.telefone || '';
    document.getElementById('contato').value = pedido.contato || '';
    document.getElementById('email').value = pedido.email || '';
    document.getElementById('valorTotalPedido').value = pedido.valor_total;
    document.getElementById('peso').value = pedido.peso || '';
    document.getElementById('quantidade').value = pedido.quantidade || '';
    document.getElementById('volumes').value = pedido.volumes || '';
    document.getElementById('localEntrega').value = pedido.local_entrega || '';
    document.getElementById('setor').value = pedido.setor || '';
    document.getElementById('previsaoEntrega').value = pedido.previsao_entrega || '';
    document.getElementById('transportadora').value = pedido.transportadora || '';
    document.getElementById('valorFrete').value = pedido.valor_frete || '';


    const vendedorSelect = document.getElementById('vendedor');
    if (window.IR) await IR.preencherVendedores(vendedorSelect, pedido.vendedor || '');

    document.getElementById('itemsContainer').innerHTML = '';
    itemCounter = 0;
    const items = Array.isArray(pedido.items) ? pedido.items : [];
    if (items.length === 0) { addItem(); }
    else {
        items.forEach((item, index) => {
            itemCounter++;
            const container = document.getElementById('itemsContainer');
            const tr = document.createElement('tr');
            tr.id = `item-${itemCounter}`;
            tr.innerHTML = buildItemRow(itemCounter, item, index);
            container.appendChild(tr);
        });
    }
    atualizarQuantidadeTotalAutomatica();
    calcularTotais();

    activateTab(0);
    document.getElementById('formModal').classList.add('show');
}

// ─── VISUALIZAR ──────────────────────────────────────────────────────────────
function viewPedido(id) {
    const pedido = pedidos.find(p => p.id === id);
    if (!pedido) return;
    document.getElementById('modalCodigo').textContent = pedido.codigo;
    const statusClass = pedido.status === 'emitida' ? 'fechada' : 'aberta';
    const statusText = pedido.status === 'emitida' ? 'EMITIDO' : 'PENDENTE';
    const dataEmissaoFormatada = pedido.data_emissao ? new Date(pedido.data_emissao).toLocaleDateString('pt-BR') : '-';

    document.getElementById('info-tab-geral').innerHTML = `
        <div class="info-section"><h4>Informações Gerais</h4>
            <div class="info-row"><span class="info-label">Responsável:</span><span class="info-value">${pedido.responsavel || pedido.vendedor || '-'}</span></div>
            <div class="info-row"><span class="info-label">Data:</span><span class="info-value">${pedido.data_registro ? formatarData(pedido.data_registro) : '-'}</span></div>
            <div class="info-row"><span class="info-label">Vendedor:</span><span class="info-value">${pedido.vendedor || '-'}</span></div>
            <div class="info-row"><span class="info-label">Atualizado Por:</span><span class="info-value">${(pedido.atualizado_por || '-').toUpperCase()}</span></div>
            <div class="info-row"><span class="info-label">Última Atualização:</span><span class="info-value">${(window.IR && IR.formatDateTime(pedido.ultima_atualizacao)) || '-'}</span></div>
            <div class="info-row"><span class="info-label">Data Emissão:</span><span class="info-value">${dataEmissaoFormatada}</span></div>
            <div class="info-row"><span class="info-label">Status:</span><span class="badge ${statusClass}">${statusText}</span></div>
        </div>`;

    document.getElementById('info-tab-faturamento').innerHTML = `
        <div class="info-section"><h4>Dados de Faturamento</h4>
            <div class="info-row"><span class="info-label">CNPJ:</span><span class="info-value">${formatarCNPJ(pedido.cnpj)}</span></div>
            <div class="info-row"><span class="info-label">Razão Social:</span><span class="info-value">${pedido.razao_social}</span></div>
            <div class="info-row"><span class="info-label">Inscrição Estadual:</span><span class="info-value">${pedido.inscricao_estadual || '-'}</span></div>
            <div class="info-row"><span class="info-label">Endereço:</span><span class="info-value">${pedido.endereco}</span></div>
            <div class="info-row"><span class="info-label">Telefone:</span><span class="info-value">${pedido.telefone || '-'}</span></div>
            <div class="info-row"><span class="info-label">Contato:</span><span class="info-value">${pedido.contato || '-'}</span></div>
            <div class="info-row"><span class="info-label">E-mail:</span><span class="info-value">${pedido.email || '-'}</span></div>
            <div class="info-row"><span class="info-label">Documento:</span><span class="info-value">${pedido.documento || '-'}</span></div>
        </div>`;

    const items = Array.isArray(pedido.items) ? pedido.items : [];
    document.getElementById('info-tab-itens').innerHTML = `
        <div class="info-section"><h4>Itens do Pedido</h4>
            <table class="items-table"><thead><tr><th>Item</th><th>Cód. Estoque</th><th>Especificação</th><th>UN</th><th>Qtd</th><th>Valor Un.</th><th>Valor Total</th><th>NCM</th></tr></thead>
            <tbody>${items.map((item, index) => `<tr>
                <td>${index + 1}</td><td>${item.codigoEstoque || '-'}</td><td>${item.especificacao || '-'}</td>
                <td>${item.unidade || '-'}</td><td>${item.quantidade || 0}</td>
                <td>${formatarMoeda(item.valorUnitario || 0)}</td><td>${item.valorTotal || 'R$ 0,00'}</td><td>${item.ncm || '-'}</td>
            </tr>`).join('')}</tbody></table>
        </div>
        <div class="info-section" style="margin-top:1.5rem;"><h4>Totais</h4>
            <div class="info-row"><span class="info-label">Valor Total:</span><span class="info-value"><strong>${pedido.valor_total || 'R$ 0,00'}</strong></span></div>
            <div class="info-row"><span class="info-label">Peso (kg):</span><span class="info-value">${pedido.peso || '-'}</span></div>
            <div class="info-row"><span class="info-label">Quantidade Total:</span><span class="info-value">${pedido.quantidade || '-'}</span></div>
            <div class="info-row"><span class="info-label">Volumes:</span><span class="info-value">${pedido.volumes || '-'}</span></div>
        </div>`;

    document.getElementById('info-tab-entrega').innerHTML = `
        <div class="info-section"><h4>Informações de Entrega</h4>
            <div class="info-row"><span class="info-label">Local de Entrega:</span><span class="info-value">${pedido.local_entrega || '-'}</span></div>
            <div class="info-row"><span class="info-label">Setor:</span><span class="info-value">${pedido.setor || '-'}</span></div>
        </div>`;

    document.getElementById('info-tab-transporte').innerHTML = `
        <div class="info-section"><h4>Informações de Transporte</h4>
            <div class="info-row"><span class="info-label">Transportadora:</span><span class="info-value">${pedido.transportadora || '-'}</span></div>
            <div class="info-row"><span class="info-label">Valor do Frete:</span><span class="info-value">${pedido.valor_frete || '-'}</span></div>
            <div class="info-row"><span class="info-label">Vendedor:</span><span class="info-value">${pedido.vendedor || '-'}</span></div>
            <div class="info-row"><span class="info-label">Previsão de Entrega:</span><span class="info-value">${pedido.previsao_entrega ? new Date(pedido.previsao_entrega).toLocaleDateString('pt-BR') : '-'}</span></div>
        </div>`;

    switchInfoTab('info-tab-geral');
    document.getElementById('infoModal').classList.add('show');
}

function closeInfoModal() { document.getElementById('infoModal').classList.remove('show'); }

function switchInfoTab(tabId, btn) {
    document.querySelectorAll('#infoModal .tab-content').forEach(tab => tab.classList.remove('active'));
    document.querySelectorAll('#infoModal .tab-btn').forEach(b => b.classList.remove('active'));
    document.getElementById(tabId).classList.add('active');
    const activeBtn = btn || (typeof event !== 'undefined' && event?.target) ||
        Array.from(document.querySelectorAll('#infoModal .tab-btn')).find(b => b.getAttribute('onclick')?.includes(tabId));
    if (activeBtn) activeBtn.classList.add('active');
}

// ─── TOGGLE EMISSÃO ──────────────────────────────────────────────────────────
async function toggleEmissao(id, checked) {
    const pedido = pedidos.find(p => p.id === id);
    if (!pedido) return;
    if (checked && pedido.status === 'pendente') { abrirModalEmissaoNF(id); return; }
    else if (!checked && pedido.status === 'emitida') {
        document.getElementById(`check-${id}`).checked = true;
        await executarReverterEmissao(id);
    }
}

function abrirModalEmissaoNF(id) {
    const pedido = pedidos.find(p => p.id === id);
    if (!pedido) return;
    const existing = document.getElementById('emissaoNFModal');
    if (existing) existing.remove();
    const nfExistente = pedido.numero_nf ? String(pedido.numero_nf).replace(/"/g, '&quot;') : '';
    const modalHTML = `
        <div class="modal-overlay" id="emissaoNFModal" style="display:flex;">
            <div class="modal-content ir-modal-confirm" style="max-width:460px;">
                <button class="close-modal ir-close" onclick="fecharModalEmissaoNF('${id}')">✕</button>
                <p style="font-size:1.05rem;margin-bottom:1rem;font-weight:600;">Informe o número da NF para confirmar a emissão do pedido ${pedido.codigo}</p>
                <input type="text" id="emissaoNFInput" placeholder="Ex: 3000" value="${nfExistente}" style="text-align:center;font-size:1.1rem;font-weight:600;letter-spacing:1px;margin:0 auto;max-width:220px;" onkeydown="if(event.key==='Enter') confirmarEmissaoComNF('${id}')">
                <div class="ir-confirm-actions" style="margin-top:1.5rem;">
                    <button type="button" onclick="confirmarEmissaoComNF('${id}')" class="ir-btn-green">Confirmar</button>
                    <button type="button" onclick="fecharModalEmissaoNF('${id}')" class="ir-btn-red">Cancelar</button>
                </div>
            </div>
        </div>`;
    document.body.insertAdjacentHTML('beforeend', modalHTML);
    setTimeout(() => document.getElementById('emissaoNFInput')?.focus(), 100);
}

function fecharModalEmissaoNF(id) {
    const modal = document.getElementById('emissaoNFModal');
    if (modal) {
        modal.style.animation = 'fadeOut 0.2s ease forwards';
        setTimeout(() => {
            modal.remove();
            const cb = document.getElementById(`check-${id}`);
            if (cb) cb.checked = false;
        }, 200);
    }
}

async function confirmarEmissaoComNF(id) {
    const input = document.getElementById('emissaoNFInput');
    const nf = input?.value?.trim() || '';
    if (!nf) { showMessage('Informe o número da NF!', 'error'); return; }
    const modal = document.getElementById('emissaoNFModal');
    if (modal) modal.remove();
    const pedido = pedidos.find(p => p.id === id);
    if (!pedido) return;
    const items = Array.isArray(pedido.items) ? pedido.items : [];
    const hasStockCode = items.some(item => item.codigoEstoque && item.codigoEstoque.trim() !== '');
    if (hasStockCode) await executarEmissao(id, nf);
    else await executarEmissaoSemEstoque(id, nf);
}

// ─── Ajuste de estoque com registro de movimentação ──────────────────────────
function buildEstoqueMovPayload(pedido, novaQuantidade) {
    return JSON.stringify({
        quantidade: novaQuantidade,
        numero_pedido: pedido.codigo,
        atualizado_por: pedido.responsavel || pedido.vendedor || null
    });
}

async function executarEmissao(id, numero_nf = null) {
    const pedido = pedidos.find(p => p.id === id);
    if (!pedido) return;
    const items = Array.isArray(pedido.items) ? pedido.items : [];
    try {
        const checkboxLabel = document.querySelector(`label[for="check-${id}"]`);
        if (checkboxLabel) { checkboxLabel.style.opacity = '0.5'; checkboxLabel.style.pointerEvents = 'none'; }
        for (const item of items) {
            if (!item.codigoEstoque) continue;
            const itemEstoque = estoqueCache[item.codigoEstoque];
            if (!itemEstoque) continue;
            const novaQuantidade = parseFloat(itemEstoque.quantidade) - item.quantidade;
            const resp = await fetch(`${API_URL}/estoque/${itemEstoque.codigo}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json', 'X-Session-Token': sessionToken },
                body: buildEstoqueMovPayload(pedido, novaQuantidade)
            });
            if (!resp.ok) throw new Error('Erro ao atualizar estoque');
        }
        const payload = { status: 'emitida', data_emissao: new Date().toISOString() };
        if (numero_nf !== null) payload.numero_nf = numero_nf;
        const response = await fetch(`${API_URL}/pedidos/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', 'X-Session-Token': sessionToken },
            body: JSON.stringify(payload)
        });
        if (!response.ok) throw new Error('Erro ao atualizar pedido');
        await Promise.all([loadPedidos(), loadEstoque()]);
        if (checkboxLabel) { checkboxLabel.style.opacity = '1'; checkboxLabel.style.pointerEvents = 'auto'; }
        showMessage(`Pedido ${pedido.codigo} emitido`, 'success');
    } catch (error) {
        console.error('Erro ao emitir:', error);
        showMessage('Erro ao emitir pedido', 'error');
        const cb = document.getElementById(`check-${id}`);
        if (cb) cb.checked = false;
    }
}

async function executarEmissaoSemEstoque(id, numero_nf = null) {
    try {
        const pedido = pedidos.find(p => p.id === id);
        if (!pedido) return;
        const checkboxLabel = document.querySelector(`label[for="check-${id}"]`);
        if (checkboxLabel) { checkboxLabel.style.opacity = '0.5'; checkboxLabel.style.pointerEvents = 'none'; }
        const payload = { status: 'emitida', data_emissao: new Date().toISOString() };
        if (numero_nf !== null) payload.numero_nf = numero_nf;
        const response = await fetch(`${API_URL}/pedidos/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', 'X-Session-Token': sessionToken },
            body: JSON.stringify(payload)
        });
        if (!response.ok) throw new Error('Erro ao atualizar pedido');
        await loadPedidos();
        if (checkboxLabel) { checkboxLabel.style.opacity = '1'; checkboxLabel.style.pointerEvents = 'auto'; }
        showMessage(`Pedido ${pedido.codigo} emitido sem referência de estoque`, 'warning');
    } catch (error) {
        console.error('Erro ao emitir:', error);
        showMessage('Erro ao emitir pedido', 'error');
        const cb = document.getElementById(`check-${id}`);
        if (cb) cb.checked = false;
    }
}

async function executarReverterEmissao(id) {
    const pedido = pedidos.find(p => p.id === id);
    if (!pedido) return;
    try {
        const items = Array.isArray(pedido.items) ? pedido.items : [];
        const checkboxLabel = document.querySelector(`label[for="check-${id}"]`);
        if (checkboxLabel) { checkboxLabel.style.opacity = '0.5'; checkboxLabel.style.pointerEvents = 'none'; }
        for (const item of items) {
            if (!item.codigoEstoque) continue;
            const itemEstoque = estoqueCache[item.codigoEstoque];
            if (!itemEstoque) continue;
            const novaQuantidade = parseFloat(itemEstoque.quantidade) + item.quantidade;
            const resp = await fetch(`${API_URL}/estoque/${itemEstoque.codigo}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json', 'X-Session-Token': sessionToken },
                body: buildEstoqueMovPayload(pedido, novaQuantidade)
            });
            if (!resp.ok) throw new Error('Erro ao atualizar estoque');
        }
        const response = await fetch(`${API_URL}/pedidos/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', 'X-Session-Token': sessionToken },
            body: JSON.stringify({ status: 'pendente', data_emissao: null })
        });
        if (!response.ok) throw new Error('Erro ao atualizar pedido');
        await Promise.all([loadPedidos(), loadEstoque()]);
        if (checkboxLabel) { checkboxLabel.style.opacity = '1'; checkboxLabel.style.pointerEvents = 'auto'; }
        showMessage(`Emissão do pedido ${pedido.codigo} revertida!`, 'success');
    } catch (error) {
        console.error('Erro ao reverter:', error);
        showMessage('Erro ao reverter emissão!', 'error');
        const cb = document.getElementById(`check-${id}`);
        if (cb) cb.checked = true;
    }
}

// ─── NF MODAL NA COLUNA ──────────────────────────────────────────────────────
function abrirModalDefinirNF(id) {
    if (!userCanToggleEmissao()) return;
    const pedido = pedidos.find(p => p.id === id);
    if (!pedido) return;
    const existing = document.getElementById('definirNFModal');
    if (existing) existing.remove();
    const modalHTML = `
        <div class="modal-overlay" id="definirNFModal" style="display:flex;">
            <div class="modal-content ir-modal-confirm" style="max-width:460px;">
                <button class="close-modal ir-close" onclick="fecharModalDefinirNF()">✕</button>
                <p style="font-size:1.05rem;margin-bottom:1rem;font-weight:600;">Qual é o número da NF para este pedido?</p>
                <input type="text" id="definirNFInput" placeholder="Número da NF" value="${pedido.numero_nf ? String(pedido.numero_nf).replace(/"/g, '&quot;') : ''}" style="text-align:center;font-size:1.1rem;font-weight:600;letter-spacing:1px;margin:0 auto;max-width:220px;" onkeydown="if(event.key==='Enter') confirmarDefinirNF('${id}')">
                <div class="ir-confirm-actions" style="margin-top:1.5rem;">
                    <button type="button" onclick="confirmarDefinirNF('${id}')" class="ir-btn-green">Salvar</button>
                    <button type="button" onclick="fecharModalDefinirNF()" class="ir-btn-red">Cancelar</button>
                </div>
            </div>
        </div>`;
    document.body.insertAdjacentHTML('beforeend', modalHTML);
    setTimeout(() => document.getElementById('definirNFInput')?.focus(), 100);
}

function fecharModalDefinirNF() {
    const modal = document.getElementById('definirNFModal');
    if (modal) { modal.style.animation = 'fadeOut 0.2s ease forwards'; setTimeout(() => modal.remove(), 200); }
}

async function confirmarDefinirNF(id) {
    if (!userCanToggleEmissao()) return;
    const pedido = pedidos.find(p => p.id === id);
    if (!pedido) return;
    const input = document.getElementById('definirNFInput');
    const valor = input?.value?.trim() || '';
    fecharModalDefinirNF();
    try {
        const response = await fetch(`${API_URL}/pedidos/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', 'X-Session-Token': sessionToken },
            body: JSON.stringify({ numero_nf: valor || null })
        });
        if (!response.ok) throw new Error('Erro ao salvar número da NF');
        await loadPedidos();
        showMessage(`Nº NF do pedido ${pedido.codigo} atualizado`, 'success');
    } catch (error) {
        console.error('Erro ao salvar NF:', error);
        showMessage('Erro ao salvar número da NF', 'error');
    }
}

// ─── ETIQUETA ────────────────────────────────────────────────────────────────
function gerarEtiqueta(id) {
    const pedido = pedidos.find(p => p.id === id);
    if (!pedido) { showMessage('Pedido não encontrado!', 'error'); return; }
    showNFModal(id);
}

function showNFModal(pedidoId) {
    const existing = document.getElementById('nfModal');
    if (existing) existing.remove();
    const pedidoRef = pedidos.find(p => p.id === pedidoId);

    // CORREÇÃO: Converte para String antes de usar o replace
    const nfExistente = pedidoRef?.numero_nf ? String(pedidoRef.numero_nf).replace(/"/g, '&quot;') : '';

    const modalHTML = `
        <div class="modal-overlay" id="nfModal" style="display:flex;">
            <div class="modal-content ir-modal-confirm" style="max-width:460px;">
                <button class="close-modal ir-close" onclick="closeNFModal()">✕</button>
                <input type="text" id="nfInput" placeholder="Número da NF" value="${nfExistente}" style="text-align:center;font-size:1.1rem;font-weight:600;letter-spacing:1px;margin:0 auto;max-width:220px;" onkeydown="if(event.key==='Enter') confirmarGerarEtiqueta('${pedidoId}')">
                <div class="ir-confirm-actions" style="margin-top:1.5rem;">
                    <button type="button" onclick="confirmarGerarEtiqueta('${pedidoId}')" class="ir-btn-green">Gerar Etiqueta</button>
                    <button type="button" onclick="closeNFModal()" class="ir-btn-red">Cancelar</button>
                </div>
            </div>
        </div>`;
    document.body.insertAdjacentHTML('beforeend', modalHTML);
    setTimeout(() => document.getElementById('nfInput')?.focus(), 100);
}

function closeNFModal() {
    const modal = document.getElementById('nfModal');
    if (modal) { modal.style.animation = 'fadeOut 0.2s ease forwards'; setTimeout(() => modal.remove(), 200); }
}

function confirmarGerarEtiqueta(pedidoId) {
    const nf = document.getElementById('nfInput')?.value?.trim();
    if (!nf) { showMessage('Informe o número da NF!', 'error'); return; }
    closeNFModal();

    const pedido = pedidos.find(p => p.id === pedidoId);
    if (!pedido) return;

    let totalVolumes = parseInt(pedido.quantidade) || 1; // Fallback seguro

    let municipio = '';
    const enderecoPartes = (pedido.endereco || '').split(',');
    municipio = enderecoPartes.length > 1 ? enderecoPartes[enderecoPartes.length - 1].trim() : (pedido.endereco || '');

    imprimirEtiquetasAutomatico(nf, totalVolumes, pedido.razao_social, municipio, pedido.endereco || '', pedido.local_entrega || '');
}

function imprimirEtiquetasAutomatico(nf, totalVolumes, destinatario, municipio, endereco, infoAdicional) {
    let labelsContent = '';
    const timestamp = new Date().getTime();

    for (let i = 1; i <= totalVolumes; i++) {
        labelsContent += `<div class='label-container'>
            <div class='logo-container'>
                <img src='/apps/imagens/etiqueta.png?v=${timestamp}' alt='Logo' style='max-width: 100px; max-height: 100px; margin-right: 15px; display: block;'>
                <div>
                    <div class='header'>I.R COMÉRCIO E <br>MATERIAIS ELÉTRICOS LTDA</div>
                    <div class='cnpj'>CNPJ: 33.149.502/0001-38</div>
                </div>
            </div>
            <div class='nf-volume-container'>
                <div class='nf-volume'>NF: ${nf}</div>
                <div class='volume'>VOLUME: ${i}/${totalVolumes}</div>
            </div>
            <hr>
            <div class='section-title'>DESTINATÁRIO:</div>
            <div class='section destinatario-text'>${destinatario}</div>
            <div class='section endereco-text'>${endereco}</div>
            ${infoAdicional ? `
                <div class='section-title additional-info'>LOCAL DE ENTREGA:</div>
                <div class='section local-entrega-text'>${infoAdicional}</div>
            ` : ""}
        </div>`;
    }

    const printSection = document.createElement('div');
    printSection.id = 'printSection';
    printSection.innerHTML = labelsContent;

    const style = document.createElement('style');
    style.id = 'printStyle';
    style.innerHTML = `
        @media print {
            @page { size: 100mm 150mm; margin: 2mm; }
            body * { visibility: hidden !important; background: transparent !important; }
            #printSection, #printSection * { visibility: visible !important; }
            #printSection { position: absolute; left: 0; top: 0; width: 100%; margin: 0; padding: 0; display: block !important; }

            /* Container: block (não flex) para o scrollHeight medir o conteúdo real.
               min-height em vez de height fixo + overflow visível = nunca corta. */
            .label-container {
                width: 96mm;
                min-height: 146mm;
                padding: 2mm;
                box-sizing: border-box;
                display: block;
                overflow: visible;
                page-break-after: always;
            }
            .logo-container { display: flex; align-items: center; margin-bottom: 10px; }
            .logo-container img { max-width: 100px; max-height: 100px; margin-right: 15px; display: block !important; visibility: visible !important; }
            .header, .cnpj, .section-title { font-weight: bold; margin-bottom: 5px; }
            .header { font-size: 14px; line-height: 1.2; }
            .cnpj { font-size: 12px; }
            .nf-volume-container { text-align: center; border: 1px solid black; padding: 5px; margin: 10px 0; }
            .nf-volume { font-size: 30px; font-weight: bold; margin-bottom: 2px; }
            .volume { font-size: 20px; font-weight: bold; margin-bottom: 5px; }
            .section {
                display: block;
                line-height: 1.15;
                word-wrap: break-word;
                overflow-wrap: break-word;
                white-space: normal;
                margin-top: 2px;
                font-size: 11px;
                max-height: none;
                overflow: visible;
            }
            .additional-info { margin-top: 10px; }
            hr { border: none; border-top: 1px solid #000; margin: 10px 0; }
        }
    `;

    document.head.appendChild(style);
    document.body.appendChild(printSection);

    // ⬇️ AUTO-FIT: reduz a fonte até o texto caber verticalmente na etiqueta
    ajustarTextosEtiqueta(printSection);

    // Aguarda a imagem carregar para não imprimir em branco
    const images = printSection.querySelectorAll('img');
    let loaded = 0;
    const totalImages = images.length;
    let printed = false;

    const triggerPrint = () => {
        if (printed) return;
        printed = true;

        // Recalcula o auto-fit logo antes de imprimir (garante fonte ajustada)
        try { ajustarTextosEtiqueta(printSection); } catch (e) {}

        window.print();

        window.onafterprint = function() {
            printSection.remove();
            style.remove();
            window.onafterprint = null;
        };

        showMessage(`${totalVolumes} etiqueta(s) gerada(s) para NF ${nf}`, 'success');
    };

    if (totalImages === 0) {
        setTimeout(triggerPrint, 100);
    } else {
        const fallbackTimer = setTimeout(triggerPrint, 2000);

        images.forEach(img => {
            if (img.complete) {
                loaded++;
                if (loaded === totalImages) {
                    clearTimeout(fallbackTimer);
                    setTimeout(triggerPrint, 100);
                }
            } else {
                img.onload = () => {
                    loaded++;
                    if (loaded === totalImages) {
                        clearTimeout(fallbackTimer);
                        setTimeout(triggerPrint, 100);
                    }
                };
                img.onerror = () => {
                    loaded++;
                    if (loaded === totalImages) {
                        clearTimeout(fallbackTimer);
                        setTimeout(triggerPrint, 100);
                    }
                };
            }
        });
    }
}

// ─── AUTO-FIT VERTICAL DO TEXTO NA ETIQUETA ─────────────────────────────────
// Mede o espaço vertical restante dentro da etiqueta (após logo, NF/volume,
// destinatário e endereço) e reduz a fonte do campo LOCAL DE ENTREGA até
// que o texto caiba inteiro. Fallback: quebra palavras longas e continua
// reduzindo até 5px.
function ajustarTextosEtiqueta(printSection) {
    if (!printSection) return;

    const FONT_MAX = 11;  // px — tamanho inicial
    const FONT_MIN = 6;   // px — mínimo legível
    const STEP = 0.5;

    printSection.querySelectorAll('.label-container').forEach(label => {
        // Calcula altura útil da etiqueta (descontando padding)
        const cs = window.getComputedStyle(label);
        const padTop = parseFloat(cs.paddingTop) || 0;
        const padBottom = parseFloat(cs.paddingBottom) || 0;
        const alturaUtil = label.clientHeight - padTop - padBottom;

        // Campos que devem se ajustar (prioridade: local de entrega)
        const campos = label.querySelectorAll('.local-entrega-text, .endereco-text, .destinatario-text');

        campos.forEach(campo => {
            // Reinicia estado
            campo.style.fontSize = FONT_MAX + 'px';
            campo.style.lineHeight = '1.15';
            campo.style.wordBreak = 'normal';
            campo.style.overflowWrap = 'break-word';
            campo.style.overflow = 'visible';
            campo.style.maxHeight = 'none';
            campo.style.height = 'auto';

            // Espaço disponível = altura útil - posição superior do campo dentro do label
            // O offsetTop já conta tudo que vem ANTES (logo, NF, destinatário, etc.)
            const offsetTopCampo = campo.offsetTop - padTop;
            const espacoDisponivel = alturaUtil - offsetTopCampo;

            let size = FONT_MAX;
            let tentativas = 0;

            // Loop 1: reduz fonte mantendo quebra normal
            while (tentativas < 60 && size > FONT_MIN) {
                campo.style.fontSize = size + 'px';
                void campo.offsetHeight; // força reflow

                if (campo.scrollHeight <= espacoDisponivel) break;

                size -= STEP;
                tentativas++;
            }

            // Loop 2: se ainda não coube, quebra palavras longas e continua reduzindo
            if (campo.scrollHeight > espacoDisponivel) {
                campo.style.wordBreak = 'break-all';
                campo.style.overflowWrap = 'anywhere';
                campo.style.hyphens = 'auto';

                while (tentativas < 100 && size > 5) {
                    campo.style.fontSize = size + 'px';
                    void campo.offsetHeight;
                    if (campo.scrollHeight <= espacoDisponivel) break;
                    size -= STEP;
                    tentativas++;
                }
            }

            // Garantia final — nada de corte silencioso
            campo.style.overflow = 'visible';
            campo.style.maxHeight = 'none';
            campo.style.height = 'auto';
        });
    });
}

// ─── EXCLUIR ─────────────────────────────────────────────────────────────────
function confirmarExcluirPedido(id) {
    const pedido = pedidos.find(p => p.id === id);
    if (!pedido) return;
    const existing = document.getElementById('deleteModal');
    if (existing) existing.remove();
    const modalHTML = `
        <div class="modal-overlay" id="deleteModal" style="display:flex;">
            <div class="modal-content ir-modal-confirm">
                <button class="close-modal ir-close" onclick="document.getElementById('deleteModal').remove()">✕</button>
                <p style="font-size:1.05rem;margin-bottom:0.5rem;">Deseja excluir o <strong>Pedido Nº ${pedido.codigo}</strong>?</p>
                <p style="color: var(--text-secondary); font-size:0.9rem;margin-bottom:1.5rem;">Esta ação não pode ser desfeita.</p>
                <div class="ir-confirm-actions">
                    <button type="button" onclick="excluirPedido('${id}', ${pedido.codigo})" class="ir-btn-green">Confirmar Exclusão</button>
                    <button type="button" onclick="document.getElementById('deleteModal').remove()" class="ir-btn-red">Cancelar</button>
                </div>
            </div>
        </div>`;
    document.body.insertAdjacentHTML('beforeend', modalHTML);
}

async function excluirPedido(id, codigo) {
    const modal = document.getElementById('deleteModal');
    if (modal) modal.remove();
    try {
        const response = await fetch(`${API_URL}/pedidos/${id}`, {
            method: 'DELETE',
            headers: { 'X-Session-Token': sessionToken }
        });
        if (!response.ok) throw new Error('Erro ao excluir pedido');
        await loadPedidos();
        showMessage(`Pedido ${codigo} excluído`, 'error');
    } catch (err) {
        console.error('Erro ao excluir:', err);
        showMessage('Erro ao excluir pedido', 'error');
    }
}