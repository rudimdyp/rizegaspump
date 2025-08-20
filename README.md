 ## Update tool Rise using nodejs (noproxy and proxy)

🌐 Web link: Rise

✔️ Faucet 

✔️ Share ETH to wallets.txt

✔️ Deposit ETH to Gateway (Inari Finance)

✔️ Withdraw WETH from Gateway (Inari Finance)

✔️ Wrap ETH => WETH (GasPump)

✔️ Unwrap WETH => ETH (GasPump)

✔️ Swap WETH to USDC (GasPump)

✔️ Swap USDC to WETH (GasPump)

✔️ Multithreading,...

============================================================

🖥 Instructions (nodejs required):

1️⃣ npm install to update the module. Configure .env file

2️⃣ Setup input data:

privateKeys.txt saves private key of evm wallet

proxy.txt saves proxy information: http://user:pass@ip:port

wallets.txt saves wallet addresses to send transactions

Faucet needs captcha, you use which type to send API key of that type in .env

3️⃣ Run the tool with the command: node main

==============================
Each of you should create your own RPC and then update it in the .env file:

C1: Access Alchemy, find rise to create RPC: => Dashboard - Alchemy

C2: Use thirdweb to create RPC: => thirdweb: The complete web3 development platform
