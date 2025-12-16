import express from "express";
import cors from "cors";
import mysql from "mysql2/promise";
import bcrypt from "bcryptjs";
import dotenv from "dotenv";

dotenv.config();

async function startServer() {
    const app = express();
    app.use(cors());
    app.use(express.json());

    const PORT = process.env.PORT || 3000;

    // ==================== CONEXÃO MYSQL ====================
    const db = await mysql.createPool({
        host: process.env.DB_HOST || "localhost",
        user: process.env.DB_USER || "root",
        password: process.env.DB_PASS || "",
        database: process.env.DB_NAME || "sistema_agendamento",
    });

    console.log("🔌 Conectado ao banco:", process.env.DB_NAME || "sistema_agendamento");

    // ==================== FUNÇÃO LOG ====================
    async function registrarLog(usuario_id, acao, detalhes) {
        try {
            await db.query(
                "INSERT INTO logs (usuario_id, acao, detalhes) VALUES (?, ?, ?)",
                [usuario_id, acao, detalhes]
            );
        } catch (err) {
            console.log("⚠ Erro ao registrar log:", err.message);
        }
    }

    // ============================================================
    // ================ USUÁRIOS =================================
    // ============================================================

    app.post("/usuarios", async (req, res) => {
        try {
            const { nome, email, senha } = req.body;

            if (!nome || !email || !senha)
                return res.status(400).json({ message: "Preencha todos os campos." });

            const [existe] = await db.query(
                "SELECT id FROM usuarios WHERE email = ?",
                [email]
            );

            if (existe.length > 0)
                return res.status(409).json({ message: "E-mail já cadastrado." });

            const hash = await bcrypt.hash(senha, 10);

            await db.query(
                "INSERT INTO usuarios (nome, email, senha) VALUES (?, ?, ?)",
                [nome, email, hash]
            );

            res.status(201).json({ message: "Usuário cadastrado com sucesso" });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.post("/login", async (req, res) => {
        try {
            const { email, senha } = req.body;

            const [rows] = await db.query("SELECT * FROM usuarios WHERE email = ?", [
                email,
            ]);

            if (rows.length === 0)
                return res.status(404).json({ message: "Usuário não encontrado" });

            const usuario = rows[0];
            const valid = await bcrypt.compare(senha, usuario.senha);

            if (!valid)
                return res.status(401).json({ message: "Senha incorreta" });

            await registrarLog(usuario.id, "Login", "Usuário autenticado");

            res.json({
                message: "Login bem-sucedido",
                usuario: {
                    id: usuario.id,
                    nome: usuario.nome,
                    email: usuario.email,
                },
            });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // ============================================================
    // ================= PACIENTES ===============================
    // ============================================================

    app.get("/pacientes", async (_, res) => {
        try {
            const [rows] = await db.query("SELECT * FROM pacientes ORDER BY nome ASC");
            res.json(rows);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.post("/pacientes", async (req, res) => {
        try {
            const { nome, cpf, telefone, data_nascimento, endereco } = req.body;

            const [cpfExiste] = await db.query(
                "SELECT id FROM pacientes WHERE cpf = ?",
                [cpf]
            );

            if (cpfExiste.length > 0)
                return res.status(409).json({ message: "CPF já cadastrado." });

            await db.query(
                `INSERT INTO pacientes (nome, cpf, telefone, data_nascimento, endereco)
                 VALUES (?, ?, ?, ?, ?)`,
                [nome, cpf, telefone, data_nascimento, endereco]
            );

            res.status(201).json({ message: "Paciente cadastrado com sucesso" });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // ============================================================
    // ================= MÉDICOS =================================
    // ============================================================

    app.get("/medicos", async (_, res) => {
        try {
            const [rows] = await db.query("SELECT * FROM medicos ORDER BY nome ASC");
            res.json(rows);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.post("/medicos", async (req, res) => {
        try {
            const {
                nome,
                especialidade,
                crm,
                horario_inicio,
                horario_fim,
                observacoes,
            } = req.body;

            const [crmExiste] = await db.query(
                "SELECT id FROM medicos WHERE crm = ?",
                [crm]
            );

            if (crmExiste.length > 0)
                return res.status(409).json({ message: "CRM já cadastrado." });

            await db.query(
                `INSERT INTO medicos (nome, especialidade, crm, horario_inicio, horario_fim, observacoes)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                [
                    nome,
                    especialidade,
                    crm,
                    horario_inicio,
                    horario_fim,
                    observacoes,
                ]
            );

            res.status(201).json({ message: "Médico cadastrado com sucesso" });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // ============================================================
    // ================ AGENDAMENTOS =============================
    // ============================================================

    app.get("/agendamentos", async (_, res) => {
        try {
            const [rows] = await db.query(`
                SELECT 
                    a.*, 
                    p.nome AS paciente, 
                    m.nome AS medico,
                    m.especialidade
                FROM agendamentos a
                JOIN pacientes p ON p.id = a.paciente_id
                JOIN medicos m ON m.id = a.medico_id
                ORDER BY a.data DESC, a.horario ASC
            `);

            res.json(rows);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.get("/agendamentos/data/:data", async (req, res) => {
        try {
            const { data } = req.params;

            const [rows] = await db.query(
                `
                SELECT 
                    a.id,
                    a.data,
                    a.horario,
                    a.status,
                    p.nome AS paciente,
                    m.nome AS medico,
                    m.especialidade
                FROM agendamentos a
                JOIN pacientes p ON p.id = a.paciente_id
                JOIN medicos m ON m.id = a.medico_id
                WHERE a.data = ?
                ORDER BY a.horario ASC
            `,
                [data]
            );

            res.json(rows);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.post("/agendamentos", async (req, res) => {
        try {
            const { paciente_id, medico_id, data, horario } = req.body;

            const [medico] = await db.query(
                "SELECT horario_inicio, horario_fim FROM medicos WHERE id = ?",
                [medico_id]
            );

            if (medico.length === 0)
                return res.status(404).json({ message: "Médico não encontrado" });

            const { horario_inicio, horario_fim } = medico[0];

            if (horario < horario_inicio || horario > horario_fim)
                return res.status(400).json({
                    message: `Horário fora do expediente do médico (${horario_inicio} - ${horario_fim}).`,
                });

            const [conflito] = await db.query(
                `
                SELECT * FROM agendamentos
                WHERE medico_id = ? AND data = ? AND horario = ? AND status = 'agendado'
            `,
                [medico_id, data, horario]
            );

            if (conflito.length > 0)
                return res.status(409).json({
                    message: "Este horário já está reservado para este médico.",
                });

            await db.query(
                `INSERT INTO agendamentos (paciente_id, medico_id, data, horario)
                 VALUES (?, ?, ?, ?)`,
                [paciente_id, medico_id, data, horario]
            );

            await registrarLog(
                null,
                "Agendamento criado",
                `Paciente ${paciente_id} -> Médico ${medico_id}`
            );

            res.status(201).json({ message: "Agendamento criado com sucesso" });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // CANCELAR (EXCLUIR) AGENDAMENTO
    app.delete("/agendamentos/:id", async (req, res) => {
        try {
            const { id } = req.params;

            const [result] = await db.query(
                "DELETE FROM agendamentos WHERE id = ?",
                [id]
            );

            if (result.affectedRows === 0)
                return res.status(404).json({ error: "Agendamento não encontrado" });

            await registrarLog(null, "Agendamento cancelado (excluído)", `ID ${id}`);

            res.json({ message: "Agendamento cancelado com sucesso" });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // ATUALIZAR STATUS
    app.put("/agendamentos/:id/status", async (req, res) => {
        try {
            const { id } = req.params;
            const { status } = req.body;

            const [result] = await db.query(
                "UPDATE agendamentos SET status = ? WHERE id = ?",
                [status, id]
            );

            if (result.affectedRows === 0)
                return res.status(404).json({ error: "Agendamento não encontrado" });

            await registrarLog(null, "Status atualizado", `ID ${id} -> ${status}`);

            res.json({ message: "Status atualizado com sucesso" });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // ============================================================
    // ================= LOGS ====================================
    // ============================================================

    app.get("/logs", async (_, res) => {
        try {
            const [rows] = await db.query(`
                SELECT 
                    l.*, 
                    u.nome AS usuario
                FROM logs l
                LEFT JOIN usuarios u ON u.id = l.usuario_id
                ORDER BY l.data_log DESC
            `);

            res.json(rows);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // ============================================================
    // ================= STATIC FRONTEND =========================
    // ============================================================

    app.use(express.static("public"));

    app.get("/", (req, res) => {
        res.sendFile("index.html", { root: "public" });
    });

     // ================= INICIAR SERVIDOR ====================
    const server = app.listen(PORT, () => {
        console.log(`🚀 Servidor rodando em http://localhost:${PORT}`);
    });

    server.on("error", (err) => {
        if (err.code === "EADDRINUSE") {
            const newPort = Number(PORT) + 1;
            console.log(`⚠ Porta ${PORT} em uso. Tentando porta ${newPort}...`);

            app.listen(newPort, () =>
                console.log(`🚀 Servidor agora rodando em http://localhost:${newPort}`)
            );
        } else {
            console.error("❌ Erro inesperado ao iniciar o servidor:", err);
        }
    });
}

// Chamada correta da função (fora dela)
startServer();

